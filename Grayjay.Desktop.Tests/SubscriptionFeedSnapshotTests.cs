using System.Text.Json;
using Grayjay.ClientServer.Models.Subscriptions;
using Grayjay.ClientServer.Serializers;
using Grayjay.ClientServer.States;
using Grayjay.Engine.Models.Feed;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Grayjay.Desktop.Tests
{
    [TestClass]
    public class SubscriptionFeedSnapshotTests
    {
        [TestMethod]
        public void WriteAndRead_RoundTripsBoundedVideos()
        {
            string directory = CreateTemporaryDirectory();
            try
            {
                var store = new SubscriptionFeedSnapshotStore(Path.Combine(directory, "subscription-feed-bootstrap.json"), 2);
                var videos = new[]
                {
                    CreateVideo("old", "channel-a", DateTime.UtcNow.AddHours(-2)),
                    CreateVideo("new", "channel-a", DateTime.UtcNow),
                    CreateVideo("middle", "channel-b", DateTime.UtcNow.AddHours(-1))
                };

                store.Write(videos);

                var result = store.Read(new[] { "channel-a", "channel-b" });

                Assert.AreEqual(2, result.Count);
                CollectionAssert.AreEqual(new[] { "new", "middle" }, result.Select(video => video.Url).ToArray());
            }
            finally
            {
                Directory.Delete(directory, true);
            }
        }

        [TestMethod]
        public void Read_FiltersChannelsNoLongerSubscribed()
        {
            string directory = CreateTemporaryDirectory();
            try
            {
                var store = new SubscriptionFeedSnapshotStore(Path.Combine(directory, "subscription-feed-bootstrap.json"));
                store.Write(new[]
                {
                    CreateVideo("kept", "channel-a", DateTime.UtcNow),
                    CreateVideo("removed", "channel-b", DateTime.UtcNow.AddMinutes(-1))
                });

                var result = store.Read(new[] { "channel-a" });

                Assert.AreEqual(1, result.Count);
                Assert.AreEqual("kept", result[0].Url);
            }
            finally
            {
                Directory.Delete(directory, true);
            }
        }

        [TestMethod]
        public void Read_ReturnsEmptyForInvalidSnapshot()
        {
            string directory = CreateTemporaryDirectory();
            try
            {
                string path = Path.Combine(directory, "subscription-feed-bootstrap.json");
                File.WriteAllText(path, "not-json");
                var store = new SubscriptionFeedSnapshotStore(path);

                var result = store.Read(new[] { "channel-a" });

                Assert.AreEqual(0, result.Count);
            }
            finally
            {
                Directory.Delete(directory, true);
            }
        }

        [TestMethod]
        public void Read_ReturnsEmptyForUnsupportedFormat()
        {
            string directory = CreateTemporaryDirectory();
            try
            {
                string path = Path.Combine(directory, "subscription-feed-bootstrap.json");
                var unsupported = new SubscriptionFeedSnapshot
                {
                    FormatVersion = SubscriptionFeedSnapshot.CurrentFormatVersion + 1,
                    CreatedAt = DateTime.UtcNow,
                    Videos = new List<PlatformVideo> { CreateVideo("old-format", "channel-a", DateTime.UtcNow) }
                };
                File.WriteAllText(path, GJsonSerializer.Serialize(unsupported));
                var store = new SubscriptionFeedSnapshotStore(path);

                var result = store.Read(new[] { "channel-a" });

                Assert.AreEqual(0, result.Count);
            }
            finally
            {
                Directory.Delete(directory, true);
            }
        }

        [TestMethod]
        public void HasActivePluginForSubscription_UsesPluginIdWithoutCallingFallback()
        {
            var enabled = new HashSet<string>(StringComparer.Ordinal) { "plugin-yt" };
            var sub = new Grayjay.ClientServer.Subscriptions.Subscription(new Grayjay.Engine.Models.Channel.PlatformChannel
            {
                ID = new Grayjay.Engine.Models.General.PlatformID { Platform = "YouTube", Value = "UC123", PluginID = "plugin-yt" },
                Url = "https://www.youtube.com/channel/UC123",
                Name = "Test Channel"
            });
            bool fallbackCalled = false;

            bool active = Grayjay.ClientServer.States.StateCache.HasActivePluginForSubscription(sub, enabled, _ =>
            {
                fallbackCalled = true;
                return true;
            });

            Assert.IsTrue(active);
            Assert.IsFalse(fallbackCalled, "PluginID lookup must not call V8 urlFallback");
        }

        [TestMethod]
        public void HasActivePluginForSubscription_ReturnsFalseForDisabledPluginIdWithoutFallback()
        {
            var enabled = new HashSet<string>(StringComparer.Ordinal) { "plugin-other" };
            var sub = new Grayjay.ClientServer.Subscriptions.Subscription(new Grayjay.Engine.Models.Channel.PlatformChannel
            {
                ID = new Grayjay.Engine.Models.General.PlatformID { Platform = "YouTube", Value = "UC123", PluginID = "plugin-yt" },
                Url = "https://www.youtube.com/channel/UC123",
                Name = "Test Channel"
            });
            bool fallbackCalled = false;

            bool active = Grayjay.ClientServer.States.StateCache.HasActivePluginForSubscription(sub, enabled, _ =>
            {
                fallbackCalled = true;
                return true;
            });

            Assert.IsFalse(active);
            Assert.IsFalse(fallbackCalled);
        }

        [TestMethod]
        public void HasActivePluginForSubscription_FallsBackToUrlWhenPluginIdMissing()
        {
            var enabled = new HashSet<string>(StringComparer.Ordinal) { "plugin-yt" };
            var sub = new Grayjay.ClientServer.Subscriptions.Subscription(new Grayjay.Engine.Models.Channel.PlatformChannel
            {
                ID = new Grayjay.Engine.Models.General.PlatformID { Platform = "YouTube", Value = "UC123", PluginID = "" },
                Url = "https://www.youtube.com/channel/UC123",
                Name = "Test Channel"
            });
            bool fallbackCalled = false;

            bool active = Grayjay.ClientServer.States.StateCache.HasActivePluginForSubscription(sub, enabled, url =>
            {
                fallbackCalled = true;
                return url.Contains("youtube.com");
            });

            Assert.IsTrue(active);
            Assert.IsTrue(fallbackCalled);
        }

        [TestMethod]
        public void PlatformContentConverter_DeserializesLockedPatreonContent()
        {
            string json = """
            {
                "ContentType": 70,
                "ContentName": null,
                "ContentThumbnails": [],
                "UnlockUrl": "https://www.patreon.com/SilentSnowStudios/posts/example-158791069",
                "LockDescription": "Exclusive for members",
                "ID": { "Platform": "Patreon", "Value": "158791069", "PluginID": "aac9e9f0-24b5-11ee-be56-0242ac120002" },
                "DateTime": 1779309685,
                "Name": "Locked post",
                "Author": { "Name": "Silent Snow", "Url": "https://www.patreon.com/SilentSnowStudios" },
                "Url": "https://www.patreon.com/SilentSnowStudios/posts/example-158791069"
            }
            """;

            var options = new JsonSerializerOptions();
            options.Converters.Add(new PlatformContentConverter());

            var content = JsonSerializer.Deserialize<PlatformContent>(json, options);

            Assert.IsInstanceOfType(content, typeof(PlatformLockedContent));
            Assert.AreEqual(Grayjay.Engine.Models.ContentType.LOCKED, content!.ContentType);
            Assert.AreEqual("Locked post", content.Name);
        }

        [TestMethod]
        public void PlatformContentConverter_DeserializesPostContent()
        {
            string json = """
            {
                "Rating": { "Type": 1, "Likes": 9 },
                "TextType": 1,
                "Content": "Post body",
                "ContentType": 2,
                "Thumbnails": [],
                "Images": [],
                "Description": "Desc",
                "ID": { "Platform": "Bilibili", "Value": "123", "PluginID": "bili" },
                "DateTime": 1779309685,
                "Name": "Bilibili post",
                "Author": { "Name": "Creator", "Url": "https://space.bilibili.com/387022690" },
                "Url": "https://t.bilibili.com/123"
            }
            """;

            var options = new JsonSerializerOptions();
            options.Converters.Add(new PlatformContentConverter());

            var content = JsonSerializer.Deserialize<PlatformContent>(json, options);

            Assert.IsInstanceOfType(content, typeof(PlatformPost));
            Assert.AreEqual(Grayjay.Engine.Models.ContentType.POST, content!.ContentType);
            Assert.AreEqual("Bilibili post", content.Name);
        }

        [TestMethod]
        public void PlatformContentConverter_DeserializesUnknownAndMissingContentTypeWithoutThrowing()
        {
            var options = new JsonSerializerOptions();
            options.Converters.Add(new PlatformContentConverter());

            string unknownJson = """{"ContentType": 999, "Name": "Future item", "Url": "https://example.com/1", "DateTime": 1779309685}""";
            string missingTypeJson = """{"Name": "Legacy item", "Url": "https://example.com/2", "DateTime": 1779309685}""";

            var unknown = JsonSerializer.Deserialize<PlatformContent>(unknownJson, options);
            var missing = JsonSerializer.Deserialize<PlatformContent>(missingTypeJson, options);

            Assert.IsNotNull(unknown);
            Assert.AreEqual("Future item", unknown!.Name);
            Assert.IsNotNull(missing);
            Assert.AreEqual(Grayjay.Engine.Models.ContentType.UNKNOWN, missing!.ContentType);
            Assert.AreEqual("Legacy item", missing.Name);
        }

        [TestMethod]
        public void RunPooledTask_CompletesWithFaultInsteadOfDeadlockingWhenWorkThrows()
        {
            var task = Grayjay.ClientServer.Subscriptions.Algorithms.SubscriptionsTaskFetchAlgorithm.RunPooledTask(
                action => Task.Run(action),
                () => throw new InvalidOperationException("Simulated deserialization failure"),
                null!);

            bool completed = Task.WhenAny(task, Task.Delay(TimeSpan.FromSeconds(2))).GetAwaiter().GetResult() == task;

            Assert.IsTrue(completed, "Pooled subscription task must always settle instead of deadlocking Wait()");
            Assert.IsTrue(task.IsFaulted);
            Assert.IsInstanceOfType(task.Exception!.InnerException, typeof(InvalidOperationException));
        }

        private static string CreateTemporaryDirectory()
        {
            string path = Path.Combine(Path.GetTempPath(), "grayjay-subscription-bootstrap-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(path);
            return path;
        }

        private static PlatformVideo CreateVideo(string suffix, string channelUrl, DateTime dateTime)
        {
            string json = $$"""
            {
                "ContentType": 1,
                "Name": "Video {{suffix}}",
                "Author": {
                    "Name": "Channel {{channelUrl}}",
                    "Url": "{{channelUrl}}"
                },
                "Url": "{{suffix}}",
                "DateTime": "{{dateTime:O}}",
                "Duration": 120
            }
            """;

            var options = new JsonSerializerOptions();
            options.Converters.Add(new PlatformContentConverter());
            return (PlatformVideo)JsonSerializer.Deserialize<PlatformContent>(json, options)!;
        }
    }
}
