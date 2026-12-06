using System.Net;
using Grayjay.ClientServer.Controllers;
using Grayjay.ClientServer.LiveChat;
using Grayjay.ClientServer.Proxy;
using Grayjay.Engine.Models;
using Grayjay.Engine.Models.Live;
using Grayjay.Engine.Models.Video.Additions;
using Grayjay.Engine.Pagers;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Grayjay.Desktop.Tests
{
    [TestClass]
    public class MemoryLeakGuardsTests
    {
        private sealed class DummyModifier : IRequestModifier
        {
            public bool AllowByteSkip => false;
            public Request ModifyRequest(string url, HttpHeaders headers) => throw new NotImplementedException();
        }

        [TestMethod]
        public void HttpProxy_EvictsOldestEntriesBeyondMaxEntries()
        {
            using var proxy = new HttpProxy(new IPEndPoint(IPAddress.Loopback, 0));
            var firstEntry = new HttpProxyRegistryEntry { Url = "https://example.com/0" };
            proxy.Add(firstEntry);

            for (int i = 1; i <= HttpProxy.MaxEntries + 25; i++)
            {
                proxy.Add(new HttpProxyRegistryEntry { Url = $"https://example.com/{i}" });
            }

            Assert.IsTrue(proxy.EntryCount <= HttpProxy.MaxEntries, $"Expected <= {HttpProxy.MaxEntries}, got {proxy.EntryCount}");
            Assert.IsFalse(proxy.Contains(firstEntry.Id), "Oldest proxy entry should have been evicted");
        }

        [TestMethod]
        public void DetailsState_ModifiersIsBounded()
        {
            var details = new DetailsController.DetailsState();
            string firstId = details.RegisterModifier(new DummyModifier());
            string lastId = firstId;

            for (int i = 0; i < DetailsController.DetailsState.MaxModifiers + 25; i++)
            {
                lastId = details.RegisterModifier(new DummyModifier());
            }

            Assert.IsTrue(
                DetailsController.DetailsState.Modifiers.Count <= DetailsController.DetailsState.MaxModifiers,
                $"Expected <= {DetailsController.DetailsState.MaxModifiers}, got {DetailsController.DetailsState.Modifiers.Count}");
            Assert.IsFalse(DetailsController.DetailsState.Modifiers.ContainsKey(firstId), "Oldest modifier should be evicted");
            Assert.IsTrue(DetailsController.DetailsState.Modifiers.ContainsKey(lastId), "Newest modifier must remain registered");
        }

        [TestMethod]
        public void LiveChatManager_HistoryIsBounded()
        {
            var events = Enumerable.Range(0, LiveChatManager.MaxHistoryEvents + 250)
                .Select(i => (PlatformLiveEvent)new LiveEventComment { Name = "User", Message = $"msg-{i}" })
                .ToArray();
            var pager = new AdhocPager<PlatformLiveEvent>(_ => Array.Empty<PlatformLiveEvent>(), events);

            var manager = new LiveChatManager(pager);
            var history = manager.GetHistory();

            Assert.AreEqual(LiveChatManager.MaxHistoryEvents, history.Count);
            Assert.AreEqual($"msg-{LiveChatManager.MaxHistoryEvents + 249}", ((LiveEventComment)history.Last()).Message);
        }
    }
}
