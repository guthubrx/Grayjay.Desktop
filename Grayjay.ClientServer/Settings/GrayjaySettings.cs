using Grayjay.ClientServer.States;
using Grayjay.Desktop.POC;
using Grayjay.Engine;
using Grayjay.Engine.Setting;
using Microsoft.AspNetCore.Authentication.Cookies;
using System.Text.Json;

namespace Grayjay.ClientServer.Settings
{
    public class GrayjaySettings : SettingsInstanced<GrayjaySettings>
    {
        public override string FileName => "settings.json";

        public void MigrateSubtitleAppearanceTextSize()
        {
            try
            {
                string json = StateApp.ReadTextFile(FileName);
                using var document = JsonDocument.Parse(json);
                if (!document.RootElement.TryGetProperty("Playback", out var playback)
                    || !playback.TryGetProperty("SubtitleAppearance", out var appearance)
                    || appearance.TryGetProperty("TextSizeScale", out _)
                    || !appearance.TryGetProperty("TextSize", out var legacyTextSize))
                    return;

                Playback.SubtitleAppearance.TextSize = legacyTextSize.GetInt32() switch
                {
                    0 => 1,
                    1 => 4,
                    2 => 7,
                    3 => 10,
                    _ => 4,
                };
                Playback.SubtitleAppearance.TextSizeScale = 2;
                Save();
            }
            catch
            {
                // L'absence ou un format de réglages antérieur ne doit jamais
                // empêcher l'application de démarrer.
            }
        }



        //[SettingsField("Language", SettingsField.DROPDOWN, "", 0)]
        public LanguageSettings Language { get; set; } = new LanguageSettings();
        public class LanguageSettings
        {
            public int AppLanguage { get; set; } = 0;
        }

        //Home
        [SettingsField("Home", "group", "Configure home page appearance", 1)]
        public HomeSettings Home { get; set; } = new HomeSettings();
        public class HomeSettings
        {
            [SettingsField("Highlights", SettingsField.TOGGLE, "Show hero banner and content carousels on the home page", 0)]
            public bool NetflixStyleHome { get; set; } = true;

            public bool ProgressBar { get; set; } = true;

        }

        //Search
        [SettingsField("Search", "group", "", 2)]
        public SearchSettings Search { get; set; } = new SearchSettings();
        public class SearchSettings
        {
            [SettingsField("Search history", SettingsField.TOGGLE, "Disable to stop recording of new search history entries", 3)]
            [SettingsAdvanced]
            public bool SearchHistory { get; set; } = true;

            //[SettingsField("Preview Feed Items", SettingsField.TOGGLE, "When the preview feedstyle is used, if items should automatically preview.", 5)]
            //public bool PreviewFeedItems { get; set; } = true;

            public bool ProgressBar { get; set; } = true;
        }

        public ChannelSettings Channel { get; set; } = new ChannelSettings();
        public class ChannelSettings
        {
            public bool ProgressBar { get; set; } = true;
        }

        [SettingsField("Subscriptions", "group", "Configure how your subscriptions works and feels", 4)]
        public SubscriptionsSettings Subscriptions { get; set; } = new SubscriptionsSettings();
        public class SubscriptionsSettings
        {
            [SettingsField("Show Subscriptions Group", SettingsField.TOGGLE, "If subscription groups should be shown above your subscriptions", 5)]
            public bool ShowSubscriptionGroups { get; set; } = true;

            [SettingsField("Use Subscriptions Exchange (Experimental)", SettingsField.TOGGLE, "Uses a centralized crowd-sourced server to significantly reduce the required requests, in exchange you submit your subscriptions to the server", 6)]
            public bool UseSubscriptionExchange { get; set; } = false;

            //[SettingsField("Preview Feed Items", SettingsField.TOGGLE, "When the preview feedstyle is used, if items should automatically preview", 6)]
            //public bool PreviewFeedItems { get; set; } = true;

            [SettingsField("Progress Bar", SettingsField.TOGGLE, "If a historical progress bar should be shown", 7)]
            [SettingsAdvanced]
            public bool ProgressBar { get; set; } = true;

            //[SettingsField("Fetch on app boot", SettingsField.TOGGLE, "Shortly after opening the app, start fetching subscriptions", 8)]
            //public bool FetchOnAppBoot { get; set; } = true;

            //[SettingsField("Fetch on tab open", SettingsField.TOGGLE, "Fetch new results when the tab is opened (if no results are present)", 9)]
            //public bool FetchOnTabOpen { get; set; } = true;


            /*
            [SettingsField("Background Update", SettingsField.DROPDOWN, "Experimental background update for subscriptions cache", 10, "background_update")]
            [SettingsDropdownOptions("")]
            public int SubscriptionsBackgroundUpdateInterval { get; set; } = 0;

            public int GetSubscriptionsBackgroundIntervalMinutes()
            {
                return SubscriptionsBackgroundUpdateInterval switch
                {
                    0 => 0,
                    1 => 15,
                    2 => 60,
                    3 => 60 * 3,
                    4 => 60 * 6,
                    5 => 60 * 12,
                    6 => 60 * 24,
                    _ => 0
                };
            }
            */

            //[SettingsField("Subscription concurrency", SettingsField.DROPDOWN, "Specify how many threads are used to fetch channels", 11)]
            //[SettingsDropdownOptions("2", "4", "8", "12", "16", "20", "30")]
            //public int SubscriptionConcurrency { get; set; } = 6;
            public int GetSubscriptionConcurrency()
            {
                var SubscriptionConcurrency = 6;
                return ThreadIndexToCount(SubscriptionConcurrency) * 2;
            }

            [SettingsField("Show Watch Metrics", SettingsField.TOGGLE, "Shows the watch time and views of each creator in the creators tab", 12)]
            public bool ShowWatchMetrics { get; set; } = false;

            //[SettingsField("Track Playtime Locally", SettingsField.TOGGLE, "Locally track playtime of subscriptions, used for subscriptions.", 13)]
            //public bool AllowPlaytimeTracking { get; set; } = true;

            //[SettingsField("Always Reload From Cache", SettingsField.TOGGLE, "This is not recommended, but possible workaround for subscription issues", 14)]
            //public bool AlwaysReloadFromCache { get; set; } = false;


            [SettingsField("Peek Channel Contents", SettingsField.TOGGLE, "Peek channel contents if supported by plugin of rate-limited calls, may increase subscription reload time", 16)]
            public bool PeekChannelContents { get; set; } = true;
        }

        [SettingsField("Player", "group", "Change behavior of the player", 5)]
        public PlaybackSettings Playback { get; set; } = new PlaybackSettings();
        public class PlaybackSettings
        {
            [SettingsField("Primary Language", SettingsField.DROPDOWN, "", -1)]
            // Same order and codes as Android's audio_languages array and Settings.getPrimaryLanguage.
            [SettingsDropdownOptions("English", "Spanish", "German", "French", "Japanese", "Korean", "Thai", "Vietnamese", "Indonesian", "Hindi", "Arabic", "Turkish", "Russian", "Portuguese", "Chinese", "Italian")]
            public int PrimaryLanguage { get; set; } = 0;

            public string GetPrimaryLanguage()
            {
                return PrimaryLanguage switch
                {
                    0 => "en",
                    1 => "es",
                    2 => "de",
                    3 => "fr",
                    4 => "ja",
                    5 => "ko",
                    6 => "th",
                    7 => "vi",
                    8 => "id",
                    9 => "hi",
                    10 => "ar",
                    11 => "tr",
                    12 => "ru",
                    13 => "pt",
                    14 => "zh",
                    15 => "it",
                    _ => null
                };
            }

            [SettingsField("Prefer Original Audio", SettingsField.TOGGLE, "Specify if original audio (eg. non-AI generated audio) is preferred over the selected language.", 0)]
            public bool PreferOriginalAudio { get; set; } = true;

            [SettingsField("Default Playback Speed", SettingsField.DROPDOWN, "", 1)]
            [SettingsDropdownOptions("0.25", "0.5", "0.75", "1.0", "1.25", "1.5", "1.75", "2.0", "2.25")]
            public int DefaultPlaybackSpeed { get; set; } = 3;

            [SettingsField("Prefetch next video", SettingsField.TOGGLE, "Prepare the next queued video, its source, and a bounded startup buffer before playback starts", 13)]
            public bool PrefetchNextVideo { get; set; } = true;

            [SettingsField("Subtitle appearance", SettingsField.GROUP, "Customize the appearance of source and translated subtitles", 14)]
            public SubtitleAppearanceSettings SubtitleAppearance { get; set; } = new SubtitleAppearanceSettings();
            public class SubtitleAppearanceSettings
            {
                [SettingsField("Text size", SettingsField.DROPDOWN, "Size of subtitles in the player", 0)]
                [SettingsDropdownOptions("16px", "18px", "20px", "22px", "24px", "26px", "28px", "30px", "32px", "34px", "36px", "38px", "40px")]
                public int TextSize { get; set; } = 4;
                public int TextSizeScale { get; set; } = 2;

                [SettingsField("Font", SettingsField.DROPDOWN, "Typeface used for subtitles", 1)]
                [SettingsDropdownOptions("Sans serif", "Serif", "Monospace")]
                public int Font { get; set; } = 0;

                [SettingsField("Text color", SettingsField.DROPDOWN, "Color of subtitle text", 2)]
                [SettingsDropdownOptions("White", "Yellow", "Cyan", "Green")]
                public int TextColor { get; set; } = 0;

                [SettingsField("Text shadow", SettingsField.DROPDOWN, "Contrast effect behind subtitle text", 3)]
                [SettingsDropdownOptions("None", "Outline", "Drop shadow")]
                public int TextShadow { get; set; } = 0;

                [SettingsField("Shadow color", SettingsField.DROPDOWN, "Color used by the subtitle shadow", 4)]
                [SettingsDropdownOptions("Black", "White")]
                public int ShadowColor { get; set; } = 0;

                [SettingsField("Text background", SettingsField.DROPDOWN, "Background directly behind each subtitle line", 5)]
                [SettingsDropdownOptions("Transparent", "Black 50%", "Black 80%", "White 70%")]
                public int TextBackground { get; set; } = 1;

                [SettingsField("Caption window", SettingsField.DROPDOWN, "Frame around the active subtitle lines", 6)]
                [SettingsDropdownOptions("Transparent", "Black 35%", "Black 65%", "White 45%")]
                public int CaptionWindow { get; set; } = 0;
            }

            public float GetDefaultPlaybackSpeed()
            {
                return DefaultPlaybackSpeed switch
                {
                    0 => 0.25f,
                    1 => 0.5f,
                    2 => 0.75f,
                    3 => 1.0f,
                    4 => 1.25f,
                    5 => 1.5f,
                    6 => 1.75f,
                    7 => 2.0f,
                    8 => 2.25f,
                    _ => 1.0f
                };
            }

            [SettingsField("Long Press Playback Speed", SettingsField.DROPDOWN, "Speed applied while holding the player", 2)]
            [SettingsDropdownOptions("1.5", "2.0", "2.5", "3.0")]
            public int LongPressPlaybackSpeed { get; set; } = 1;

            [SettingsField("Preferred Quality", SettingsField.DROPDOWN, "Default quality for watching a video", 2)]
            [SettingsDropdownOptions("Automatic (1080p)", "2160p", "1440p", "1080p", "720p", "480p", "360p", "240p", "144p")]
            public int PreferredQuality { get; set; } = 0;
            public int GetPreferredQualityHeight() => QualityIndexToHeight(PreferredQuality);
            public int GetPreferredQualityPixelCount()
            {
                int height = QualityIndexToHeight(PreferredQuality);
                return (int)(height * (16 / (double)9)) * height;
            }

            [SettingsField("Horizontal Recommendations", SettingsField.TOGGLE, "Show recommendations below the player as a horizontal scrolling list instead of a vertical sidebar", 3)]
            public bool RecommendationsCarousel { get; set; } = false;

            [SettingsField("Show Continue Watching", SettingsField.TOGGLE, "Show a row of unfinished videos near the player", 4)]
            public bool ContinueWatchingEnabled { get; set; } = false;

            [SettingsField("Horizontal Continue Watching", SettingsField.TOGGLE, "Show continue watching as a horizontal carousel instead of a vertical sidebar list", 5)]
            public bool ContinueWatchingCarousel { get; set; } = true;

            [SettingsField("Horizontal Queue", SettingsField.TOGGLE, "Show the playback queue as a horizontal carousel below the player in theater mode", 6)]
            public bool QueueCarousel { get; set; } = false;

            [SettingsField("Side-by-side Carousels", SettingsField.TOGGLE, "When multiple carousels are horizontal, display them side by side instead of stacked", 7)]
            public bool CarouselsSideBySide { get; set; } = false;

            [SettingsField("Always show the seekbar", SettingsField.TOGGLE, "Keep the progress bar (with the Smart Chapters heatmap) visible even after the controls fade out", 10)]
            public bool KeepProgressBarVisible { get; set; } = false;

            [SettingsField("Seekbar drop (when alone)", SettingsField.DROPDOWN, "How much lower the seekbar sits when shown on its own", 11)]
            [SettingsDropdownOptions("0px", "10px", "20px", "30px", "40px", "50px", "60px")]
            public int SeekbarOffset { get; set; } = 0;

            [SettingsField("Seekbar opacity (when alone)", SettingsField.DROPDOWN, "Transparency of the seekbar heatmap and handle when shown on its own", 12)]
            [SettingsDropdownOptions("100%", "85%", "70%", "55%", "40%", "25%", "15%")]
            public int SeekbarOpacity { get; set; } = 0;

            [SettingsField("Persist Queue", SettingsField.TOGGLE, "Restore your playback queue between sessions", 8)]
            public bool PersistQueue { get; set; } = true;

            [SettingsField("Binge Watch Order", SettingsField.DROPDOWN, "Order in which channel videos are queued when starting a binge watch session", 9)]
            [SettingsDropdownOptions("Newest first", "Oldest first")]
            public int BingeWatchOrder { get; set; } = 0;

            [SettingsField("Binge Watch Exclude Watched", SettingsField.TOGGLE, "Exclude videos you have already watched when starting a binge watch session", 10)]
            public bool BingeWatchExcludeWatched { get; set; } = true;

            [SettingsField("Next Up Countdown", SettingsField.DROPDOWN, "Seconds before automatically playing the next video in the queue. Set to Off to disable the next-up overlay.", 11)]
            [SettingsDropdownOptions("Off", "3 seconds", "5 seconds", "10 seconds", "15 seconds")]
            public int NextUpCountdown { get; set; } = 2;

            public int GetNextUpCountdownSeconds()
            {
                return NextUpCountdown switch
                {
                    0 => 0,
                    1 => 3,
                    2 => 5,
                    3 => 10,
                    4 => 15,
                    _ => 5
                };
            }


            /*
            [SettingsField("Preferred Preview Quality", SettingsField.DROPDOWN, "Default qaulity while previewing a video in a feed", 4)]
            [SettingsDropdownOptions("Automatic", "2160p", "1440p", "1080p", "720p", "480p", "360p", "240p", "144p")]
            public int PreferredPreviewQuality { get; set; } = 5;

            
            [SettingsField("Resume After Preview", SettingsField.DROPDOWN, "When watching a video in preview mode, resume at the position when opening the video.", 7)]
            [SettingsDropdownOptions("Start at Beginning", "Resume after 10s", "Always Resume")]
            public int ResumeAfterPreview { get; set; } = 1;

            public bool ShouldResumePreview(long previewedPosition)
            {
                if (ResumeAfterPreview == 2)
                    return true;
                if (ResumeAfterPreview == 1 && previewedPosition > 10)
                    return true;
                return false;
            }*/


            [SettingsField("Live Chat Webview", SettingsField.TOGGLE, "Use the live chat web window when available over the native window", 9)]
            public bool UseLiveChatWindow { get; set; } = true;

            [SettingsField("Native UMP Playback", SettingsField.TOGGLE, "Allow plugins to provide native UMP (SABR) streams. Plugins may need a reload after changing this.", 10)]
            public bool NativeUmp { get; set; } = true;

            [SettingsField("Warm Up Widevine at Startup", SettingsField.TOGGLE, "Start the installed Widevine playback helper at app startup to reduce the delay before playing protected videos. Uses additional memory. Requires restart", 11)]
            [SettingsAdvanced]
            public bool WarmupWidevineOnStartup { get; set; } = false;

            //[SettingsField("Hide Known Broken Livechats", SettingsField.TOGGLE, "Some live chats are known to have compatibility issues with desktop, this setting disables those (Recommended)", 7)]
            //public bool HideBrokenLivechats { get; set; } = true;
        }

        /*
        [SettingsField("", "group", "", 6)]
        public CommentSettings Comments { get; set; } = new CommentSettings();
        public class CommentSettings
        {
            [SettingsField("Default Comment Section", SettingsField.DROPDOWN, "", 0)]
            [SettingsDropdownOptions("")]
            public int DefaultCommentSection { get; set; } = 0;

            [SettingsField("Bad Reputation Comments Fading", SettingsField.TOGGLE, "If a comment with a very bad reputation should be faded or not", 0)]
            public bool BadReputationCommentsFading { get; set; } = true;
        }
        */

        [SettingsField("Downloads", "group", "Configure downloading of videos", 7)]
        public DownloadSettings Downloads { get; set; } = new DownloadSettings();
        public class DownloadSettings
        {

            [SettingsField("Default Video Quality", SettingsField.DROPDOWN, "", 2)]
            [SettingsDropdownOptions("Automatic", "2160p", "1440p", "1080p", "720p", "480p", "360p", "240p", "144p")]
            public int PreferredVideoQuality { get; set; } = 3;


            [SettingsField("Default Audio Quality", SettingsField.DROPDOWN, "", 3)]
            [SettingsDropdownOptions("Low Bitrate", "High Bitrate")]
            public int PreferredAudioQuality { get; set; } = 1;

            //public bool IsHighBitrateDefault() => PreferredAudioQuality > 0;

            [SettingsField("Byte Range Download", SettingsField.TOGGLE, "Attempt to utilize byte ranges", 4)]
            //public bool ByteRangeDownload { get; set; } = true;

            //[SettingsField("ByteRange Concurrency", SettingsField.DROPDOWN, "Number of concurrent threads to multiple download speed", 5)]
            //[SettingsDropdownOptions("1", "2", "4", "6", "8", "10", "15")]
            //public int ByteRangeConcurrency { get; set; } = 3;


            public int GetByteRangeThreadCount()
            {
                return ThreadIndexToCount(3);//ByteRangeConcurrency);
            }
        }

        /*
        [SettingsField("Browsing", "group", "Configure browsing behavior", 8)]
        public BrowsingSettings Browsing { get; set; } = new BrowsingSettings();
        public class BrowsingSettings
        {
            [SettingsField("Enable Video Cache", SettingsField.TOGGLE, "Cache to quickly load previously fetched videos", 0)]
            public bool VideoCache { get; set; } = true;
        }*/

        [SettingsField("Casting", "group", "Configure casting", 9)]
        public CastingSettings Casting { get; set; } = new CastingSettings();
        public class CastingSettings
        {
            [SettingsField("Enabled", SettingsField.TOGGLE, "Enable casting", 0)]
            public bool Enabled { get; set; } = true;
        }
        

        [SettingsField("Logging", SettingsField.GROUP, "", 10)]
        public LoggingSettings Logging { get; set; } = new LoggingSettings();
        public class LoggingSettings
        {
            [SettingsField("Log Level", SettingsField.DROPDOWN, "", 0)]
            [SettingsDropdownOptions("None", "Error", "Warning", "Information", "Verbose", "Debug")]
            public int LogLevel { get; set; } = 2;

        }

        [SettingsField("Synchronization", "group", "Configure synchronization", 11)]
        public SynchronizationSettings Synchronization { get; set; } = new SynchronizationSettings();
        public class SynchronizationSettings
        {
            [SettingsField("Enabled", SettingsField.TOGGLE, "Enable synchronization", 0)]
            public bool Enabled { get; set; } = false;

            [SettingsField("mDNS Broadcast", SettingsField.TOGGLE, "Allow device to broadcast presence using mDNS", 1)]
            [SettingsAdvanced]
            public bool Broadcast { get; set; } = true;

            [SettingsField("mDNS Connect", SettingsField.TOGGLE, "Allow device to search for and initiate connection with known paired devices using mDNS", 2)]
            [SettingsAdvanced]
            public bool ConnectDiscovered { get; set; } = true;

            [SettingsField("Connect Last Known", SettingsField.TOGGLE, "Allow device to automatically connect to last known endpoints", 3)]
            [SettingsAdvanced]
            public bool ConnectLast { get; set; } = true;

            [SettingsField("Relay Enable", SettingsField.TOGGLE, "Allow device to use a relay for discovery/relaying connection", 4)]
            public bool DiscoverThroughRelay { get; set; } = true;

            [SettingsField("Relay Pairing", SettingsField.TOGGLE, "Allow device to be paired through the relay", 4)]
            [SettingsAdvanced]
            public bool PairThroughRelay { get; set; } = true;

            [SettingsField("Relay Connect Relayed", SettingsField.TOGGLE, "Allow device to be connected to using a relayed connection", 4)]
            [SettingsAdvanced]
            public bool ConnectThroughRelay { get; set; } = true;

            [SettingsField("Relay Connect Direct", SettingsField.TOGGLE, "Allow device to be directly connected to using relay published information", 4)]
            [SettingsAdvanced]
            public bool ConnectLocalDirectThroughRelay { get; set; } = true;

            [SettingsField("Bind Listener", SettingsField.TOGGLE, "Allow device to be directly connected to", 4)]
            [SettingsAdvanced]
            public bool LocalConnections { get; set; } = true;
        }

        [SettingsField("Notifications", "group", "Configure update notifications", 11)]
        public NotificationSettings Notifications { get; set; } = new NotificationSettings();
        public class NotificationSettings
        {
            [SettingsField("App Updates", SettingsField.TOGGLE, "Enable app update notifications", 0)]
            public bool AppUpdates { get; set; } = true;

            [SettingsField("Plugin Updates", SettingsField.TOGGLE, "Enable plugin update notifications", 0)]
            public bool PluginUpdates { get; set; } = true;
        }

        [SettingsField("Browser", SettingsField.GROUP, "Configure the embedded browser", 12)]
        public BrowserSettings Browser { get; set; } = new BrowserSettings();
        public class BrowserSettings
        {
            [SettingsField("Disable Sandbox", SettingsField.TOGGLE, "Linux only. Run the embedded browser without the Chromium sandbox. Only use this if pages crash or stay blank. Requires restart", 0)]
            [SettingsAdvanced]
            public bool DisableSandbox { get; set; } = false;
        }

        [SettingsField("Updater", SettingsField.GROUP, "", 13)]
        public UpdaterSettings Updater { get; } = new UpdaterSettings();

        public class UpdaterSettings
        {

            [SettingsField("Run Updater as Administrator", SettingsField.TOGGLE, "Runs the updater as administrator, may avoid issues for some users. (Only works for Windows)", 0)]
            public bool UpdaterAsAdmin { get; set; } = false;
        }

        [SettingsField("Info", SettingsField.GROUP, "", 14)]
        public InfoData Info { get; } = new InfoData();

        public class InfoData
        {
            [SettingsField("Version Code", SettingsField.READONLY, "", 1, "code")]
            public string versionCode { get; } = Constants.App.Version.ToString();

            [SettingsField("Version Name", SettingsField.READONLY, "", 2)]
            public string versionName { get; } = "Desktop";

            [SettingsField("Version Type", SettingsField.READONLY, "", 3)]
            public string versionType { get; } = "stable";

            [SettingsField("Updater Version", SettingsField.READONLY, "", 4)]
            public string updaterVersion { get; set; } = "Unknown";

            [SettingsField("Mode", SettingsField.READONLY, "", 9)]
            public string mode => (GrayjayServer.Instance?.ServerMode ?? false) ? "Server" : (GrayjayServer.Instance?.HeadlessMode ?? false) ? "Headless" : "UI";
        }



        private static int QualityIndexToHeight(int index)
        {
            return index switch
            {
                0 => 1080,
                1 => 2160,
                2 => 1440,
                3 => 1080,
                4 => 720,
                5 => 480,
                6 => 360,
                7 => 240,
                8 => 144,
                _ => 1080
            };
        }
        private static int ThreadIndexToCount(int index)
        {
            switch (index)
            {
                case 0: return 1;
                case 1: return 2;
                case 2: return 4;
                case 3: return 6;
                case 4: return 8;
                case 5: return 10;
                case 6: return 15;
                default: return 1;
            }
        }

        [SettingsField("Smart Analysis", "group", "Configure Smart Analysis, Smart Chapters, and Smart TV", 10)]
        public XRayPanelSettings XrayPanel { get; set; } = new XRayPanelSettings();
        public class XRayPanelSettings
        {
            [SettingsField("Background opacity", SettingsField.DROPDOWN, "Transparency of the panel background", 0)]
            [SettingsDropdownOptions("30%", "45%", "55%", "68%", "80%", "92%")]
            public int Opacity { get; set; } = 3;

            [SettingsField("Font size", SettingsField.DROPDOWN, "Text size inside the panel", 1)]
            [SettingsDropdownOptions("5px", "6px", "7px", "8px", "9px", "10px", "11px", "12px", "13px", "14px", "15px", "16px", "17px", "18px", "19px", "20px", "21px", "22px", "23px", "24px", "25px", "26px", "27px", "28px", "29px", "30px")]
            public int FontSize { get; set; } = 9;

            [SettingsField("Max theses shown", SettingsField.DROPDOWN, "Number of main theses displayed (All = no limit)", 2)]
            [SettingsDropdownOptions("All", "1", "2", "3", "4", "5")]
            public int MaxTheses { get; set; } = 0;

            [SettingsField("Global summary length", SettingsField.DROPDOWN, "Max characters shown in the global summary", 3)]
            [SettingsDropdownOptions("All", "100", "200", "350", "500")]
            public int GlobalSummaryChars { get; set; } = 0;

            [SettingsField("Chapter summary length", SettingsField.DROPDOWN, "Max characters shown per chapter summary", 4)]
            [SettingsDropdownOptions("All", "80", "150", "250", "400")]
            public int ChapterSummaryChars { get; set; } = 2;

            [SettingsField("Generation language", SettingsField.DROPDOWN, "Language of generated chapter titles, summaries, and subtitles translated from any different source language. Auto uses the video's language without a translated subtitle track.", 5)]
            [SettingsDropdownOptions("Auto (video language)", "Français", "English", "Español", "Deutsch", "Italiano", "Português", "Nederlands")]
            public int GenerationLanguage { get; set; } = 0;

            [SettingsField("Smart Block", SettingsField.TOGGLE, "Automatically skip promotional segments detected by Smart Analysis. Runs in addition to SponsorBlock when both are enabled.", 6)]
            public bool SmartBlock { get; set; } = false;

            [SettingsField("Auto-generate on video open", SettingsField.TOGGLE, "When enabled, queue missing Smart Chapters and translated subtitles with priority when a video opens. Playback is never delayed.", 7)]
            public bool AutoGenerateOnVideoOpen { get; set; } = false;

            [SettingsField("Smart TV", SettingsField.GROUP, "Configure Smart TV session building", 20)]
            public SmartTvSettings SmartTv { get; set; } = new SmartTvSettings();
            public class SmartTvSettings
            {
                [SettingsField("Target duration", SettingsField.DROPDOWN, "Target playback duration for a fixed Smart TV session", 0)]
                [SettingsDropdownOptions("15 min", "30 min", "45 min", "1 hour", "1h 30", "2 hours", "3 hours", "4 hours", "6 hours")]
                public int TargetDuration { get; set; } = 3;

                [SettingsField("Max videos", SettingsField.DROPDOWN, "Maximum number of videos in a fixed Smart TV session", 1)]
                [SettingsDropdownOptions("3", "5", "8", "12", "16", "24", "32", "50")]
                public int MaxVideos { get; set; } = 2;

                [SettingsField("Max chapters", SettingsField.DROPDOWN, "Maximum number of chapters in a fixed Smart TV session", 2)]
                [SettingsDropdownOptions("5", "8", "12", "16", "24", "36", "50", "75", "100")]
                public int MaxChapters { get; set; } = 2;

                [SettingsField("Max chapters per video", SettingsField.DROPDOWN, "Limit how much one video can dominate a Smart TV session", 3)]
                [SettingsDropdownOptions("1", "2", "3", "4", "5", "All")]
                public int MaxChaptersPerVideo { get; set; } = 1;

                [SettingsField("Minimum chapter score", SettingsField.DROPDOWN, "Lowest Smart Chapter score eligible for Smart TV sessions", 4)]
                [SettingsDropdownOptions("Any", "0.45", "0.55", "0.65", "0.75", "0.85", "0.92")]
                public int MinimumScore { get; set; } = 2;

                [SettingsField("Candidate videos scanned", SettingsField.DROPDOWN, "How many candidate videos are loaded to build one Smart TV session", 5)]
                [SettingsDropdownOptions("12", "24", "40", "60", "100")]
                public int CandidateVideos { get; set; } = 1;

                [SettingsField("Repeat video penalty", SettingsField.DROPDOWN, "Score penalty applied to the second, third, etc. chapter from the same video", 6)]
                [SettingsDropdownOptions("None", "Light", "Medium", "Strong")]
                public int RepeatVideoPenalty { get; set; } = 1;

                [SettingsField("Tile preview thumbnails", SettingsField.DROPDOWN, "How many first-video thumbnails are shown on Smart TV tiles", 7)]
                [SettingsDropdownOptions("None", "1", "2", "3", "4")]
                public int TilePreviewThumbnails { get; set; } = 4;

                [SettingsField("Intro summary", SettingsField.DROPDOWN, "How Smart TV chapter context appears when playback moves to another video", 8)]
                [SettingsDropdownOptions("Do not show", "Show until closed", "Auto-close")]
                public int IntroSummaryMode { get; set; } = 2;

                [SettingsField("Intro close delay", SettingsField.DROPDOWN, "How long the Smart TV chapter context stays visible in auto-close mode", 9)]
                [SettingsDropdownOptions("3 sec", "5 sec", "7 sec", "9 sec", "12 sec", "15 sec", "20 sec", "30 sec", "45 sec", "1 min")]
                public int IntroCloseDelay { get; set; } = 3;

                [SettingsField("Editorial mix", SettingsField.DROPDOWN, "Balance continuity, discovery, and new angles when building the next fixed Smart TV session", 10)]
                [SettingsDropdownOptions("Balanced", "Stay on topic", "Explore")]
                public int EditorialMix { get; set; } = 0;

                [SettingsField("Creator variety", SettingsField.DROPDOWN, "Prefer different creators when Smart TV candidates are similarly relevant", 11)]
                [SettingsDropdownOptions("None", "Light", "Medium", "Strong")]
                public int CreatorVariety { get; set; } = 1;
            }

            // English language name understood by the generator, or null for
            // "Auto" so the generator keeps the video's language.
            public string? GenerationLanguageName() => GenerationLanguage switch
            {
                1 => "French",
                2 => "English",
                3 => "Spanish",
                4 => "German",
                5 => "Italian",
                6 => "Portuguese",
                7 => "Dutch",
                _ => null,
            };
        }

    }

}
