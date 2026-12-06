using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Grayjay.ClientServer.Models.Highlights;
using Grayjay.ClientServer.Serializers;
using Grayjay.Desktop.POC;
using Grayjay.Engine.Models.Feed;

namespace Grayjay.ClientServer.States;

public static class StateHighlights
{
    private const string StoreName = "highlights";
    private const string TranscriptCacheName = "transcripts_cache";
    private const double InterestMinScore = 0.55;
    private const double InterestStrongScore = 0.88;
    private const double InterestExcellentScore = 0.93;

    private static DirectoryInfo StoreDirectory
    {
        get
        {
            var dir = new DirectoryInfo(Path.Combine(StateApp.GetAppDirectory().FullName, StoreName));
            if (!dir.Exists)
                dir.Create();
            return dir;
        }
    }

    private static readonly object _debounceLock = new();
    private static FileSystemWatcher? _watcher;
    private static System.Threading.Timer? _debounce;
    private static volatile bool _watcherActive;
    private static readonly HighlightsDiskIndex _highlightsIndex = new();
    private static readonly TranscriptDiskIndex _transcriptIndex = new();

    // Surveille le dossier highlights : toute creation/modif/suppression de
    // fichier (par l'app, le script de batch, ou a la main) invalide le cache
    // incremental et notifie le frontend sans relire tout le dossier.
    static StateHighlights()
    {
        try
        {
            var dir = StoreDirectory;
            _watcher = new FileSystemWatcher(dir.FullName, "*.json")
            {
                NotifyFilter = NotifyFilters.FileName | NotifyFilters.LastWrite | NotifyFilters.Size,
                IncludeSubdirectories = false,
                EnableRaisingEvents = true
            };
            FileSystemEventHandler onChange = (_, _) =>
            {
                _highlightsIndex.MarkDirty();
                NotifyDebounced();
            };
            _watcher.Created += onChange;
            _watcher.Changed += onChange;
            _watcher.Deleted += onChange;
            _watcher.Renamed += (_, _) =>
            {
                _highlightsIndex.MarkDirty();
                NotifyDebounced();
            };
            _watcher.Error += (_, _) => _highlightsIndex.MarkDirty();
            _watcherActive = true;
        }
        catch (Exception ex)
        {
            Logger.w(nameof(StateHighlights), $"Failed to start highlights watcher: {ex.Message}");
            _watcherActive = false;
        }
    }

    // Regroupe les rafales d'evenements (une ecriture = plusieurs events) en une
    // seule notification sans creer un nouveau Timer a chaque evenement.
    private static void NotifyDebounced()
    {
        lock (_debounceLock)
        {
            if (_debounce == null)
            {
                _debounce = new System.Threading.Timer(_ => StateWebsocket.HighlightsChanged(""), null, 500, Timeout.Infinite);
            }
            else
            {
                _debounce.Change(500, Timeout.Infinite);
            }
        }
    }

    public static VideoHighlightSet? Get(string videoUrl)
    {
        if (string.IsNullOrWhiteSpace(videoUrl))
            return null;

        var dir = StoreDirectory;
        var directFile = GetFile(videoUrl);
        if (directFile.Exists)
            return _highlightsIndex.ReadAndCacheFile(directFile);

        return _highlightsIndex.FindByUrl(dir, videoUrl, trustDirtyFlag: _watcherActive);
    }

    public static bool HasTranscript(string videoUrl)
    {
        if (string.IsNullOrWhiteSpace(videoUrl))
            return false;

        if (GetTranscriptFile(videoUrl).Exists)
            return true;

        return _transcriptIndex.FindFileByUrl(TranscriptCacheDirectory, videoUrl) != null;
    }

    public static VideoHighlightTranscript? GetTranscript(string videoUrl)
    {
        if (string.IsNullOrWhiteSpace(videoUrl))
            return null;

        var file = GetTranscriptFile(videoUrl);
        if (file.Exists)
            return ReadTranscript(file);

        var matched = _transcriptIndex.FindFileByUrl(TranscriptCacheDirectory, videoUrl);
        return matched != null && matched.Exists ? ReadTranscript(matched) : null;
    }

    public static List<VideoHighlightSet> GetAll()
    {
        return _highlightsIndex.GetAll(StoreDirectory, trustDirtyFlag: _watcherActive);
    }

    public static List<VideoHighlightSummary> GetSummaries()
    {
        var sets = GetAll();
        var cachedVideos = StateCache.GetCachedVideos(sets
            .Where(set => set.Video == null)
            .Select(set => set.VideoUrl));

        return sets
            .Select(set => CreateSummary(set, cachedVideos.GetValueOrDefault(set.VideoUrl)))
            .ToList();
    }

    public static List<VideoHighlightMixCandidate> GetMixCandidates()
    {
        var sets = GetAll();
        var cachedVideos = StateCache.GetCachedVideos(sets
            .Where(set => set.Video == null)
            .Select(set => set.VideoUrl));

        return sets
            .Select(set => CreateMixCandidate(set, cachedVideos.GetValueOrDefault(set.VideoUrl)))
            .OrderByDescending(candidate => candidate.UpdatedAt)
            .ThenBy(candidate => candidate.VideoUrl, StringComparer.Ordinal)
            .ToList();
    }

    private static VideoHighlightSummary CreateSummary(VideoHighlightSet set, PlatformVideo? cachedVideo)
    {
        var segments = set.Segments ?? new List<VideoHighlightSegment>();
        var scored = segments.Where(s => s.Score.HasValue).ToList();
        var useful = segments.Where(s => (s.Score ?? InterestMinScore) >= InterestMinScore).ToList();
        var video = set.Video ?? cachedVideo;

        return new VideoHighlightSummary
        {
            VideoUrl = set.VideoUrl,
            Source = set.Source ?? "external",
            UpdatedAt = set.UpdatedAt,
            SegmentCount = scored.Count > 0 ? useful.Count : segments.Count,
            TotalDuration = segments.Sum(s => Math.Max(0, s.End - s.Start)),
            InterestingDuration = scored.Count > 0
                ? useful.Sum(s => Math.Max(0, s.End - s.Start))
                : segments.Sum(s => Math.Max(0, s.End - s.Start)),
            AverageScore = scored.Count > 0 ? scored.Average(s => ClampScore(s.Score!.Value)) : null,
            TopScore = scored.Count > 0 ? scored.Max(s => ClampScore(s.Score!.Value)) : null,
            StrongSegmentCount = scored.Count(s => ClampScore(s.Score!.Value) >= InterestStrongScore),
            ExcellentSegmentCount = scored.Count(s => ClampScore(s.Score!.Value) >= InterestExcellentScore),
            GlobalSummary = set.GlobalSummary,
            EditorialProfile = set.EditorialProfile,
            Video = video
        };
    }

    private static VideoHighlightMixCandidate CreateMixCandidate(VideoHighlightSet set, PlatformVideo? cachedVideo)
    {
        var summary = CreateSummary(set, cachedVideo);
        return new VideoHighlightMixCandidate
        {
            VideoUrl = set.VideoUrl,
            UpdatedAt = set.UpdatedAt,
            Video = summary.Video,
            MixProfile = set.MixProfile,
            GlobalSummary = set.GlobalSummary,
            EditorialProfile = set.EditorialProfile,
            Theses = set.Theses,
            AverageScore = summary.AverageScore,
            TopScore = summary.TopScore,
            InterestingDuration = summary.InterestingDuration,
            Segments = set.Segments ?? new List<VideoHighlightSegment>()
        };
    }

    private static double ClampScore(double value)
    {
        if (double.IsNaN(value) || double.IsInfinity(value))
            return 0;
        return Math.Max(0, Math.Min(1, value));
    }

    public static VideoHighlightSet CreateOrUpdate(VideoHighlightSet set, PlatformVideo? fallbackVideo = null)
    {
        Validate(set);

        var existing = Get(set.VideoUrl);
        set.SchemaVersion = set.SchemaVersion <= 0 ? 1 : set.SchemaVersion;
        set.Source = string.IsNullOrWhiteSpace(set.Source) ? "external" : set.Source;
        set.CreatedAt = existing?.CreatedAt ?? (set.CreatedAt == default ? DateTime.UtcNow : set.CreatedAt.ToUniversalTime());
        set.UpdatedAt = DateTime.UtcNow;
        set.Video ??= fallbackVideo ?? existing?.Video;
        set.Segments = set.Segments
            .Where(s => s.End > s.Start)
            .OrderBy(s => s.Start)
            .ToList();
        set.PromotionSegments = set.PromotionSegments?
            .Where(s => s.End > s.Start)
            .OrderBy(s => s.Start)
            .ToList();

        var file = GetFile(set.VideoUrl);
        var json = GJsonSerializer.AndroidCompatible.SerializeObj(set);
        File.WriteAllText(file.FullName, json, Encoding.UTF8);
        file.Refresh();
        _highlightsIndex.Upsert(file, set);
        return set;
    }

    public static bool Delete(string videoUrl)
    {
        var file = GetFile(videoUrl);
        if (!file.Exists)
            file = FindFileByUrl(videoUrl);

        if (file == null || !file.Exists)
            return false;

        file.Delete();
        _highlightsIndex.Remove(file.Name);
        return true;
    }

    private static FileInfo? FindFileByUrl(string videoUrl)
    {
        return _highlightsIndex.FindFileByUrl(StoreDirectory, videoUrl, trustDirtyFlag: _watcherActive);
    }

    private static VideoHighlightSet? Read(FileInfo file)
    {
        try
        {
            var json = File.ReadAllText(file.FullName, Encoding.UTF8);
            return GJsonSerializer.AndroidCompatible.DeserializeObj<VideoHighlightSet>(json);
        }
        catch (Exception ex)
        {
            Logger.w(nameof(StateHighlights), $"Failed to read highlight set [{file.Name}]: {ex.Message}");
            return null;
        }
    }

    public sealed class HighlightsDiskIndex
    {
        private sealed record CachedEntry(string FullPath, DateTime LastWriteUtc, long Length, VideoHighlightSet? Set);

        private readonly object _lock = new();
        private readonly Dictionary<string, CachedEntry> _byFile = new(StringComparer.Ordinal);
        private readonly Dictionary<string, string> _fileByExactUrl = new(StringComparer.Ordinal);
        private readonly Dictionary<string, string> _fileByYoutubeId = new(StringComparer.Ordinal);
        private bool _initialized;
        private volatile bool _dirty = true;
        private DateTime _lastDirWriteUtc = DateTime.MinValue;

        public int DiskReadCount { get; private set; }

        public void MarkDirty()
        {
            _dirty = true;
        }

        public VideoHighlightSet? ReadAndCacheFile(FileInfo file)
        {
            file.Refresh();
            if (!file.Exists)
            {
                Remove(file.Name);
                return null;
            }

            lock (_lock)
            {
                if (_byFile.TryGetValue(file.Name, out var existing) &&
                    existing.LastWriteUtc == file.LastWriteTimeUtc &&
                    existing.Length == file.Length)
                {
                    return existing.Set;
                }
            }

            var set = Read(file);
            lock (_lock)
            {
                DiskReadCount++;
                UpsertLocked(file.Name, file.FullName, file.LastWriteTimeUtc, file.Length, set);
            }
            return set;
        }

        public void Upsert(FileInfo file, VideoHighlightSet set)
        {
            lock (_lock)
            {
                UpsertLocked(file.Name, file.FullName, file.LastWriteTimeUtc, file.Length, set);
            }
        }

        public void Remove(string fileName)
        {
            lock (_lock)
            {
                if (_byFile.Remove(fileName, out var removed))
                    RemoveLookupEntriesLocked(fileName, removed.Set?.VideoUrl);
            }
        }

        public VideoHighlightSet? FindByUrl(DirectoryInfo dir, string videoUrl, bool trustDirtyFlag)
        {
            lock (_lock)
            {
                SyncLocked(dir, trustDirtyFlag);
                return TryLookupLocked(videoUrl, out var entry) ? entry.Set : null;
            }
        }

        public FileInfo? FindFileByUrl(DirectoryInfo dir, string videoUrl, bool trustDirtyFlag)
        {
            lock (_lock)
            {
                SyncLocked(dir, trustDirtyFlag);
                return TryLookupLocked(videoUrl, out var entry) ? new FileInfo(entry.FullPath) : null;
            }
        }

        public List<VideoHighlightSet> GetAll(DirectoryInfo dir, bool trustDirtyFlag)
        {
            lock (_lock)
            {
                SyncLocked(dir, trustDirtyFlag);
                return _byFile.Values
                    .Where(e => e.Set != null)
                    .Select(e => e.Set!)
                    .OrderByDescending(x => x.UpdatedAt)
                    .ToList();
            }
        }

        private bool TryLookupLocked(string videoUrl, out CachedEntry entry)
        {
            var trimmed = videoUrl.Trim();
            if (_fileByExactUrl.TryGetValue(trimmed, out var exactFile) && _byFile.TryGetValue(exactFile, out entry!))
                return true;

            var ytId = ExtractYouTubeVideoId(trimmed);
            if (ytId != null && _fileByYoutubeId.TryGetValue(ytId, out var ytFile) && _byFile.TryGetValue(ytFile, out entry!))
                return true;

            entry = null!;
            return false;
        }

        private void SyncLocked(DirectoryInfo dir, bool trustDirtyFlag)
        {
            dir.Refresh();
            var dirWriteUtc = dir.Exists ? dir.LastWriteTimeUtc : DateTime.MinValue;
            if (_initialized && !_dirty && (trustDirtyFlag || dirWriteUtc == _lastDirWriteUtc))
                return;

            _dirty = false;
            _lastDirWriteUtc = dirWriteUtc;
            _initialized = true;

            if (!dir.Exists)
            {
                _byFile.Clear();
                _fileByExactUrl.Clear();
                _fileByYoutubeId.Clear();
                return;
            }

            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (var file in dir.EnumerateFiles("*.json"))
            {
                seen.Add(file.Name);
                var writeUtc = file.LastWriteTimeUtc;
                var length = file.Length;
                if (_byFile.TryGetValue(file.Name, out var existing) &&
                    existing.LastWriteUtc == writeUtc &&
                    existing.Length == length)
                {
                    continue;
                }

                var set = Read(file);
                DiskReadCount++;
                UpsertLocked(file.Name, file.FullName, writeUtc, length, set);
            }

            var removedFiles = _byFile.Keys.Where(name => !seen.Contains(name)).ToList();
            foreach (var fileName in removedFiles)
            {
                if (_byFile.Remove(fileName, out var removed))
                    RemoveLookupEntriesLocked(fileName, removed.Set?.VideoUrl);
            }
        }

        private void UpsertLocked(string fileName, string fullPath, DateTime lastWriteUtc, long length, VideoHighlightSet? set)
        {
            if (_byFile.TryGetValue(fileName, out var old))
                RemoveLookupEntriesLocked(fileName, old.Set?.VideoUrl);

            _byFile[fileName] = new CachedEntry(fullPath, lastWriteUtc, length, set);
            var url = set?.VideoUrl?.Trim();
            if (string.IsNullOrEmpty(url))
                return;

            _fileByExactUrl[url] = fileName;
            var ytId = ExtractYouTubeVideoId(url);
            if (ytId != null)
                _fileByYoutubeId[ytId] = fileName;
        }

        private void RemoveLookupEntriesLocked(string fileName, string? videoUrl)
        {
            var url = videoUrl?.Trim();
            if (string.IsNullOrEmpty(url))
                return;

            if (_fileByExactUrl.TryGetValue(url, out var existingFile) && existingFile == fileName)
                _fileByExactUrl.Remove(url);

            var ytId = ExtractYouTubeVideoId(url);
            if (ytId != null && _fileByYoutubeId.TryGetValue(ytId, out var existingYtFile) && existingYtFile == fileName)
                _fileByYoutubeId.Remove(ytId);
        }
    }

    public sealed class TranscriptDiskIndex
    {
        private sealed record TranscriptMeta(string FullPath, DateTime LastWriteUtc, long Length, string? VideoUrl, string? YoutubeId);

        private readonly object _lock = new();
        private readonly Dictionary<string, TranscriptMeta> _byFile = new(StringComparer.Ordinal);
        private readonly Dictionary<string, string> _fileByExactUrl = new(StringComparer.Ordinal);
        private readonly Dictionary<string, string> _fileByYoutubeId = new(StringComparer.Ordinal);
        private bool _initialized;
        private DateTime _lastDirWriteUtc = DateTime.MinValue;

        public int DiskHeaderReadCount { get; private set; }

        public FileInfo? FindFileByUrl(DirectoryInfo dir, string videoUrl)
        {
            lock (_lock)
            {
                SyncLocked(dir);
                var trimmed = videoUrl.Trim();
                if (_fileByExactUrl.TryGetValue(trimmed, out var exactFile) && _byFile.TryGetValue(exactFile, out var exactMeta))
                    return new FileInfo(exactMeta.FullPath);

                var ytId = ExtractYouTubeVideoId(trimmed);
                if (ytId != null && _fileByYoutubeId.TryGetValue(ytId, out var ytFile) && _byFile.TryGetValue(ytFile, out var ytMeta))
                    return new FileInfo(ytMeta.FullPath);

                return null;
            }
        }

        private void SyncLocked(DirectoryInfo dir)
        {
            dir.Refresh();
            var dirWriteUtc = dir.Exists ? dir.LastWriteTimeUtc : DateTime.MinValue;
            if (_initialized && dirWriteUtc == _lastDirWriteUtc)
                return;

            _initialized = true;
            _lastDirWriteUtc = dirWriteUtc;

            if (!dir.Exists)
            {
                _byFile.Clear();
                _fileByExactUrl.Clear();
                _fileByYoutubeId.Clear();
                return;
            }

            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (var file in dir.EnumerateFiles("*.json"))
            {
                seen.Add(file.Name);
                var writeUtc = file.LastWriteTimeUtc;
                var length = file.Length;
                if (_byFile.TryGetValue(file.Name, out var existing) &&
                    existing.LastWriteUtc == writeUtc &&
                    existing.Length == length)
                {
                    continue;
                }

                var url = ReadTranscriptVideoUrlFast(file);
                DiskHeaderReadCount++;
                UpsertLocked(file.Name, file.FullName, writeUtc, length, url);
            }

            var removedFiles = _byFile.Keys.Where(name => !seen.Contains(name)).ToList();
            foreach (var fileName in removedFiles)
            {
                if (_byFile.Remove(fileName, out var removed))
                    RemoveLookupEntriesLocked(fileName, removed.VideoUrl, removed.YoutubeId);
            }
        }

        private void UpsertLocked(string fileName, string fullPath, DateTime lastWriteUtc, long length, string? videoUrl)
        {
            if (_byFile.TryGetValue(fileName, out var old))
                RemoveLookupEntriesLocked(fileName, old.VideoUrl, old.YoutubeId);

            var trimmed = videoUrl?.Trim();
            var ytId = string.IsNullOrEmpty(trimmed) ? null : ExtractYouTubeVideoId(trimmed);
            _byFile[fileName] = new TranscriptMeta(fullPath, lastWriteUtc, length, trimmed, ytId);

            if (!string.IsNullOrEmpty(trimmed))
                _fileByExactUrl[trimmed] = fileName;
            if (ytId != null)
                _fileByYoutubeId[ytId] = fileName;
        }

        private void RemoveLookupEntriesLocked(string fileName, string? videoUrl, string? ytId)
        {
            if (!string.IsNullOrEmpty(videoUrl) && _fileByExactUrl.TryGetValue(videoUrl, out var existingFile) && existingFile == fileName)
                _fileByExactUrl.Remove(videoUrl);
            if (!string.IsNullOrEmpty(ytId) && _fileByYoutubeId.TryGetValue(ytId, out var existingYtFile) && existingYtFile == fileName)
                _fileByYoutubeId.Remove(ytId);
        }

        // Lit uniquement le champ videoUrl sans deserialiser les milliers de cues en memoire.
        private static string? ReadTranscriptVideoUrlFast(FileInfo file)
        {
            try
            {
                using var stream = File.OpenRead(file.FullName);
                var headLen = (int)Math.Min(4096, stream.Length);
                var headBuffer = new byte[headLen];
                var bytesRead = stream.Read(headBuffer, 0, headLen);
                if (TryExtractVideoUrlFromPrefix(headBuffer.AsSpan(0, bytesRead), out var urlFromPrefix))
                    return urlFromPrefix;

                if (stream.Length <= headLen)
                    return null;

                stream.Position = 0;
                using var doc = JsonDocument.Parse(stream);
                foreach (var prop in doc.RootElement.EnumerateObject())
                {
                    if (prop.Name.Equals("videoUrl", StringComparison.OrdinalIgnoreCase) && prop.Value.ValueKind == JsonValueKind.String)
                        return prop.Value.GetString();
                }
            }
            catch (Exception ex)
            {
                Logger.w(nameof(StateHighlights), $"Failed to inspect transcript header [{file.Name}]: {ex.Message}");
            }
            return null;
        }

        private static bool TryExtractVideoUrlFromPrefix(ReadOnlySpan<byte> buffer, out string? videoUrl)
        {
            videoUrl = null;
            try
            {
                var reader = new Utf8JsonReader(buffer, isFinalBlock: false, state: default);
                if (!reader.Read() || reader.TokenType != JsonTokenType.StartObject)
                    return false;

                while (reader.Read())
                {
                    if (reader.TokenType == JsonTokenType.EndObject)
                        return false;
                    if (reader.TokenType != JsonTokenType.PropertyName)
                        return false;

                    var isVideoUrl = reader.ValueTextEquals("videoUrl") || reader.ValueTextEquals("VideoUrl");
                    if (!reader.Read())
                        return false;

                    if (isVideoUrl && reader.TokenType == JsonTokenType.String)
                    {
                        videoUrl = reader.GetString();
                        return true;
                    }

                    if (reader.TokenType == JsonTokenType.StartObject || reader.TokenType == JsonTokenType.StartArray)
                    {
                        if (!reader.TrySkip())
                            return false;
                    }
                }
            }
            catch
            {
                return false;
            }
            return false;
        }
    }

    private static void Validate(VideoHighlightSet set)
    {
        if (string.IsNullOrWhiteSpace(set.VideoUrl))
            throw new ArgumentException("Missing videoUrl");
        if (set.Segments.Count == 0)
            throw new ArgumentException("Missing segments");

        foreach (var segment in set.Segments)
        {
            if (string.IsNullOrWhiteSpace(segment.Title))
                throw new ArgumentException("Each segment needs a title");
            if (segment.Start < 0 || segment.End <= segment.Start)
                throw new ArgumentException($"Invalid segment range for [{segment.Title}]");
        }

        if (set.PromotionSegments == null)
            return;

        foreach (var segment in set.PromotionSegments)
        {
            if (string.IsNullOrWhiteSpace(segment.Category))
                throw new ArgumentException("Each promotion segment needs a category");
            if (string.IsNullOrWhiteSpace(segment.Source))
                throw new ArgumentException("Each promotion segment needs a source");
            if (segment.Start < 0 || segment.End <= segment.Start)
                throw new ArgumentException($"Invalid promotion segment range for [{segment.Category}]");
        }
    }

    private static FileInfo GetFile(string videoUrl)
    {
        return new FileInfo(Path.Combine(StoreDirectory.FullName, Hash(videoUrl) + ".json"));
    }

    private static DirectoryInfo TranscriptCacheDirectory
    {
        get
        {
            var dir = new DirectoryInfo(Path.Combine(StateApp.GetAppDirectory().FullName, TranscriptCacheName));
            if (!dir.Exists)
                dir.Create();
            return dir;
        }
    }

    private static FileInfo GetTranscriptFile(string videoUrl)
    {
        return new FileInfo(Path.Combine(TranscriptCacheDirectory.FullName, Hash(videoUrl) + ".json"));
    }

    private static VideoHighlightTranscript? ReadTranscript(FileInfo file)
    {
        try
        {
            var json = File.ReadAllText(file.FullName, Encoding.UTF8);
            var transcript = GJsonSerializer.AndroidCompatible.DeserializeObj<VideoHighlightTranscript>(json);
            if (string.IsNullOrWhiteSpace(transcript?.VideoUrl))
                return null;

            transcript.Cues = (transcript.Cues ?? new List<VideoHighlightSubtitleCue>())
                .Where(cue => cue.End > cue.Start && !string.IsNullOrWhiteSpace(cue.Text))
                .OrderBy(cue => cue.Start)
                .ToList();
            return transcript.Cues.Count > 0 ? transcript : null;
        }
        catch (Exception ex)
        {
            Logger.w(nameof(StateHighlights), $"Failed to read transcript [{file.Name}]: {ex.Message}");
            return null;
        }
    }

    private static bool UrlsMatch(string? storedUrl, string? requestedUrl)
    {
        if (string.IsNullOrWhiteSpace(storedUrl) || string.IsNullOrWhiteSpace(requestedUrl))
            return false;

        if (string.Equals(storedUrl.Trim(), requestedUrl.Trim(), StringComparison.Ordinal))
            return true;

        var storedYoutubeId = ExtractYouTubeVideoId(storedUrl);
        var requestedYoutubeId = ExtractYouTubeVideoId(requestedUrl);
        return storedYoutubeId != null &&
            requestedYoutubeId != null &&
            string.Equals(storedYoutubeId, requestedYoutubeId, StringComparison.Ordinal);
    }

    private static string? ExtractYouTubeVideoId(string value)
    {
        if (string.IsNullOrWhiteSpace(value))
            return null;

        var match = Regex.Match(
            value,
            @"(?:youtube(?:-nocookie)?\.com/(?:watch\?[^#\s]*v=|embed/|shorts/|live/)|youtu\.be/)([A-Za-z0-9_-]{11})",
            RegexOptions.IgnoreCase);
        if (match.Success)
            return match.Groups[1].Value;

        match = Regex.Match(value, @"(?:[?&]v=)([A-Za-z0-9_-]{11})", RegexOptions.IgnoreCase);
        return match.Success ? match.Groups[1].Value : null;
    }

    private static string Hash(string value)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(value.Trim()));
        return Convert.ToHexString(bytes).ToLowerInvariant();
    }
}
