using System.Text;
using Grayjay.ClientServer.States;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Grayjay.Desktop.Tests
{
    [TestClass]
    public class StateHighlightsCacheTests
    {
        [TestMethod]
        public void HighlightsDiskIndex_CachesReadsAndOnlyReloadsModifiedFiles()
        {
            string dirPath = CreateTemporaryDirectory();
            try
            {
                var dir = new DirectoryInfo(dirPath);
                WriteHighlightFile(dirPath, "a.json", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "First");
                WriteHighlightFile(dirPath, "b.json", "https://www.youtube.com/watch?v=abcdefghijk", "Second");

                var index = new StateHighlights.HighlightsDiskIndex();

                var all1 = index.GetAll(dir, trustDirtyFlag: true);
                Assert.AreEqual(2, all1.Count);
                Assert.AreEqual(2, index.DiskReadCount);

                // Subsequent reads and missing URL lookups must perform zero disk reads.
                var all2 = index.GetAll(dir, trustDirtyFlag: true);
                Assert.AreEqual(2, all2.Count);
                Assert.IsNotNull(index.FindByUrl(dir, "https://youtu.be/dQw4w9WgXcQ?t=42", trustDirtyFlag: true));
                Assert.IsNull(index.FindByUrl(dir, "https://www.youtube.com/watch?v=notindexed1", trustDirtyFlag: true));
                Assert.AreEqual(2, index.DiskReadCount);

                // Adding one file and marking dirty should only read the new file.
                WriteHighlightFile(dirPath, "c.json", "https://www.youtube.com/watch?v=zzzzzzzzzzz", "Third");
                index.MarkDirty();

                var all3 = index.GetAll(dir, trustDirtyFlag: true);
                Assert.AreEqual(3, all3.Count);
                Assert.AreEqual(3, index.DiskReadCount);
            }
            finally
            {
                Directory.Delete(dirPath, true);
            }
        }

        [TestMethod]
        public void TranscriptDiskIndex_IndexesHeadersWithoutRepeatedScans()
        {
            string dirPath = CreateTemporaryDirectory();
            try
            {
                var dir = new DirectoryInfo(dirPath);
                string largeCues = string.Join(",", Enumerable.Range(0, 500).Select(i => $"{{\"start\":{i},\"end\":{i + 1},\"text\":\"cue {i}\"}}"));
                File.WriteAllText(
                    Path.Combine(dirPath, "t1.json"),
                    $"{{\"videoUrl\":\"https://www.youtube.com/watch?v=dQw4w9WgXcQ\",\"cues\":[{largeCues}]}}",
                    Encoding.UTF8);

                var index = new StateHighlights.TranscriptDiskIndex();

                var match = index.FindFileByUrl(dir, "https://youtu.be/dQw4w9WgXcQ");
                Assert.IsNotNull(match);
                Assert.AreEqual("t1.json", match!.Name);
                Assert.AreEqual(1, index.DiskHeaderReadCount);

                // Repeated lookups for present and absent videos perform zero additional disk reads.
                Assert.IsNotNull(index.FindFileByUrl(dir, "https://www.youtube.com/watch?v=dQw4w9WgXcQ"));
                Assert.IsNull(index.FindFileByUrl(dir, "https://www.youtube.com/watch?v=missing1234"));
                Assert.AreEqual(1, index.DiskHeaderReadCount);
            }
            finally
            {
                Directory.Delete(dirPath, true);
            }
        }

        private static string CreateTemporaryDirectory()
        {
            string path = Path.Combine(Path.GetTempPath(), "grayjay-highlights-cache-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(path);
            return path;
        }

        private static void WriteHighlightFile(string dir, string fileName, string videoUrl, string title)
        {
            string json = $$"""
            {
                "schemaVersion": 1,
                "videoUrl": "{{videoUrl}}",
                "source": "external",
                "updatedAt": "2026-12-06T10:00:00Z",
                "segments": [
                    { "start": 0, "end": 60, "title": "{{title}}" }
                ]
            }
            """;
            File.WriteAllText(Path.Combine(dir, fileName), json, Encoding.UTF8);
        }
    }
}
