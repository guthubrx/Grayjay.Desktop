import { createSignal, type Component, For, createResource, Show, createEffect, createMemo, Accessor, onCleanup } from 'solid-js';
import styles from './index.module.css';
import { SubscriptionsBackend } from '../../backend/SubscriptionsBackend';
import SearchBar from '../../components/topbars/SearchBar';
import ScrollContainer from '../../components/containers/ScrollContainer';
import VideoThumbnailView from '../../components/content/VideoThumbnailView';
import VirtualGrid from '../../components/containers/VirtualGrid';
import { useVideo } from '../../contexts/VideoProvider';
import { createResourceDefault, dateFromAny, proxyImage, proxyImageVariable } from '../../utility';
import { HomeBackend } from '../../backend/HomeBackend';
import ContentGrid from '../../components/containers/ContentGrid';
import NavigationBar from '../../components/topbars/NavigationBar';

import StateWebsocket from '../../state/StateWebsocket';
import StateGlobal from '../../state/StateGlobal';
import ReloadButton from '../../components/buttons/ReloadButton';
import LoaderGrid from '../../components/basics/loaders/LoaderGrid';
import { Pager } from '../../backend/models/pagers/Pager';
import Button from '../../components/buttons/Button';
import UIOverlay from '../../state/UIOverlay';

import { IPlatformContent } from '../../backend/models/content/IPlatformContent';
import { IPlatformVideo } from '../../backend/models/content/IPlatformVideo';
import { ContentType } from '../../backend/models/ContentType';

import { ImportBackend } from '../../backend/ImportBackend';

import iconEdit from '../../assets/icons/icon24_edit.svg'
import iconQuestion from '../../assets/icons/icon24_faq.svg'
import iconSubscriptions from '../../assets/icons/icon_nav_subscriptions.svg'
import iconSearch from '../../assets/icons/icon24_search.svg'
import { useNavigate } from '@solidjs/router';
import EmptyContentView from '../../components/EmptyContentView';
import { DialogButton, DialogDescriptor, IDialogOutput } from '../../overlays/OverlayDialog';
import { SettingsBackend } from '../../backend/SettingsBackend';
import { focusable } from '../../focusable'; void focusable;
import { selectSubscriptionPager } from '../../utils/subscriptionBootstrap';

//const subs = await SubscriptionsBackend.subscriptions();
//const subPager = await SubscriptionsBackend.subscriptionPager();
const video = useVideo();

//console.log(subs);
//console.log(subPager);

const STORAGE_SUBSCRIPTIONS = 'grayjay_subscriptions_page_subscriptions_v1';
const STORAGE_SUBSCRIPTION_GROUPS = 'grayjay_subscriptions_page_groups_v1';
const STORAGE_SUBSCRIPTION_CACHE = 'grayjay_subscriptions_page_cache_v1';
const SUBSCRIPTION_CACHE_SIZE = 120;

function loadStoredArray<T>(key: string): T[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function saveStoredArray<T>(key: string, items: T[], limit?: number) {
  try {
    localStorage.setItem(key, JSON.stringify(typeof limit === 'number' ? items.slice(0, limit) : items));
  } catch {}
}

function createStaticPager(items: IPlatformContent[]): Pager<IPlatformContent> {
  const pager = new class extends Pager<IPlatformContent> {
    fetchLoad = async () => ({ results: items, hasMore: false } as PagerResult<IPlatformContent>);
    fetchNextPage = async () => ({ results: [], hasMore: false } as PagerResult<IPlatformContent>);
  };
  pager.data.push(...items);
  pager.dataFiltered.push(...items);
  pager.hasMore = false;
  return pager;
}

const SubscriptionsPage: Component = () => {
  const navigate = useNavigate();

  const [subProgress$, setSubProgress] = createSignal<number>(0);
  
  let [selectedCreators$, setSelectedCreators] = createSignal<string[]>([]);
  const hasSelectedCreator$ = createMemo(()=> selectedCreators$() && selectedCreators$().length > 0);
  let [selectedGroup$, setSelectedGroup] = createSignal<string>();

  StateWebsocket.registerHandlerNew("subProgress", (packet)=>{
    const activeScope = selectedGroup$() ?? "global";
    if (packet.id && packet.id !== activeScope)
      return;
    const total = packet.payload?.total ?? 0;
    const progress = packet.payload?.progress ?? 0;
    if (total > 0)
      setSubProgress(progress / total);
  }, "subsbar");
  StateWebsocket.registerHandlerNew("SubscriptionGroupsChanged", (packet)=>{
    subGroupsResource.refetch()
  }, "subsbar");
  StateWebsocket.registerHandlerNew("SubscriptionsChanged", (packet)=>{
    subsResource.refetch();
  }, "subsbar");
  onCleanup(() => {
    StateWebsocket.unregisterHandler("subProgress", "subsbar");
    StateWebsocket.unregisterHandler("SubscriptionGroupsChanged", "subsbar");
    StateWebsocket.unregisterHandler("SubscriptionsChanged", "subsbar");
  });

  let doUpdate = false;
  let doGroupUpdate = false;
  const [subs$, subsResource] = createResourceDefault(async () => [], async () => {
    const subscriptions = await SubscriptionsBackend.subscriptions();
    if (subscriptions.length > 0)
      saveStoredArray(STORAGE_SUBSCRIPTIONS, subscriptions);
    return subscriptions;
  }, { initialValue: loadStoredArray<ISubscription>(STORAGE_SUBSCRIPTIONS) }, []);
  const [subGroups$, subGroupsResource] = createResourceDefault(async () => [], async () => {
    const groups = await SubscriptionsBackend.subscriptionGroups();
    if (groups.length > 0)
      saveStoredArray(STORAGE_SUBSCRIPTION_GROUPS, groups);
    return groups;
  }, { initialValue: loadStoredArray<ISubscriptionGroup>(STORAGE_SUBSCRIPTION_GROUPS) }, []);
  
  const storedSubscriptionCache = loadStoredArray<IPlatformContent>(STORAGE_SUBSCRIPTION_CACHE);
  const [subCachePager$, subPagerCacheResource] = createResourceDefault(async () => {
    const pager = await SubscriptionsBackend.subscriptionCachePager();
    if (pager.data.length > 0)
      saveStoredArray(STORAGE_SUBSCRIPTION_CACHE, pager.data, SUBSCRIPTION_CACHE_SIZE);
    return pager;
  }, { initialValue: storedSubscriptionCache.length > 0 ? createStaticPager(storedSubscriptionCache) : undefined });
  const bootstrapPager$ = createMemo(() => {
    const bootstrap = StateGlobal.subscriptionBootstrap$();
    return bootstrap?.results?.length ? createStaticPager(bootstrap.results) : undefined;
  });
  const [subPager$, subPagerResource] = createResourceDefault(async () => {
    const shouldUpdate = doUpdate;
    doUpdate = false;
    return await SubscriptionsBackend.subscriptionPagerLazy(shouldUpdate);
  });
  let lastSyncedLivePagerId: string | undefined;
  createEffect(() => {
    const livePager = subPager$();
    if (!livePager || !livePager.hadInitialUpdate$())
      return;
    if (livePager.id && livePager.id === lastSyncedLivePagerId)
      return;
    lastSyncedLivePagerId = livePager.id;
    setSubProgress(1);
    if (livePager.data.length > 0)
      saveStoredArray(STORAGE_SUBSCRIPTION_CACHE, livePager.data, SUBSCRIPTION_CACHE_SIZE);
    subPagerCacheResource.refetch();
  });
  const [subGroupPager$, subGroupPagerResource] = createResourceDefault(async () => {
    const id = selectedGroup$();
    if(!id)
      return undefined;

    const shouldUpdate = doGroupUpdate;
    doGroupUpdate = false;
    try {
      return await SubscriptionsBackend.subscriptionGroupPager(id, shouldUpdate);
    } finally {
      if (shouldUpdate)
        setSubProgress(1);
    }
  });
  const [filterPager$, filterPagerResource] = createResourceDefault(async () => {
    const url = selectedCreators$();
    if(!url || url.length == 0)
      return undefined;

    const filterPager =  await SubscriptionsBackend.subscriptionFilterChannelPager(url[0]);
    return filterPager;
  });
  createEffect(()=>{
    console.log("Group changed: " + selectedGroup$());
    subGroupPagerResource.refetch();
  });
  const currentPager$ = createMemo(()=>{
    if(!selectedGroup$()) {
      if(selectedCreators$() && selectedCreators$().length > 0 && filterPager$.state == "ready") {
        const filterPagerResult = filterPager$();
        return filterPagerResult;
      }
      const livePager = subPager$();
      const cachePager = subCachePager$();
      const cacheUsable = !!cachePager && !cachePager.error && cachePager.data.length > 0;
      const bootstrapPager = bootstrapPager$();
      const selected = selectSubscriptionPager<Pager<IPlatformContent>>({
        bootstrap: bootstrapPager ? { itemCount: bootstrapPager.data.length, value: bootstrapPager } : undefined,
        cache: cacheUsable ? { itemCount: cachePager.data.length, value: cachePager } : undefined,
        live: livePager ? { itemCount: livePager.data.length, value: livePager } : undefined,
        liveReady: subPager$.state == "ready" && (!!livePager?.hadInitialUpdate$() || !cacheUsable)
      });
      return selected?.value;
    }
    else
      return subGroupPager$();
  });
  createEffect(()=>{
    const pager = currentPager$();
    console.log("Current pager changed", {filteredItems: pager?.dataFiltered.length, items: pager?.data.length});
    if(pager)
      updateFilter(pager, getFilter());
  })

  enum FilterType {
    Media = 0,
    Playlists,
    Posts,
    Live,
    Planned,
    Watched
  }
  
  const filters = [
    {
      name: "Media",
      active: createSignal(true)
    },
    {
      name: "Playlists",
      active: createSignal(true)
    },
    {
      name: "Posts",
      active: createSignal(true)
    },
    {
      name: "Live",
      active: createSignal(true)
    },
    {
      name: "Planned",
      active: createSignal(false)
    },
    {
      name: "Watched",
      active: createSignal(true)
    }
  ];
  function toggleFilter(index: number){
    filters[index].active[1](!filters[index].active[0]());
    const pager = currentPager$();
    if(pager)
      updateFilter(pager, getFilter());
  }
  function getFilter() {
    return (obj: IPlatformContent)=>{
      //const creators = selectedCreators$();
      //if(creators.length > 0 && creators.indexOf(obj.author.url) < 0)
      //  return false;

      if(obj.contentType == ContentType.MEDIA) {
        const video = obj as IPlatformVideo;
        if (!filters[FilterType.Media].active[0]())
          return false;
        if(!filters[FilterType.Live].active[0]() && video.isLive)
          return false;
        if(!filters[FilterType.Planned].active[0]() && ((dateFromAny(video.dateTime)?.diffNow()?.milliseconds ?? 0) > 0))
          return false;
      }
      else if(obj.contentType == ContentType.POST && !filters[FilterType.Posts].active[0]())
        return false;
      else if(obj.contentType == ContentType.PLAYLIST && !filters[FilterType.Playlists].active[0]())
        return false;
      else if(obj.contentType == ContentType.NESTED_VIDEO && !filters[FilterType.Media].active[0]())
        return false;

      if(!filters[FilterType.Watched].active[0]()) {
        if(((obj as any)?.metadata)?.watched)
          return false;
      }
      return true;
    };
  }

  function toggleCreator(channelUrl: string) {
    if(selectedCreators$() && selectedCreators$().indexOf(channelUrl) >= 0)
      setSelectedCreators([]);
    else
      setSelectedCreators([channelUrl]);
    filterPagerResource.refetch();
    /*
    const existingIndex = selectedCreators$().indexOf(creatorId);
    if(existingIndex >= 0)
      setSelectedCreators(selectedCreators$().filter(x=>x != creatorId));
    else
      setSelectedCreators(selectedCreators$().concat([creatorId]));
      const pager = currentPager$();
      if(pager)
        updateFilter(pager, getFilter());
      */
  }

  function updateFilter(pager: Pager<IPlatformContent>, condition: (obj: IPlatformContent)=>boolean){
    pager.setFilter(condition);
  }

  function reloadSubscriptions(update: boolean) {
    if (selectedGroup$()) {
      doGroupUpdate = update;
      if (update) setSubProgress(0.02);
      subGroupPagerResource.refetch();
      return;
    }
    doUpdate = update;
    if (update) setSubProgress(0.02);
    subPagerResource.refetch();
  }
  function newSubscriptionGroup() {
    UIOverlay.overlayNewSubscriptionGroup((group)=>{
      subGroupsResource.refetch();
    });
  }
  function dismissSubscriptionGroups() {
    UIOverlay.dialog({
      icon: iconQuestion,
      title: "Are you sure?",
      description: "If you change your mind later you can re-enable it in settings.",
      buttons: [
        {
          title: "Cancel",
          onClick(output: IDialogOutput) {

          }
        } as DialogButton,
        {
          title: "Dismiss",
          style: "primary",
          onClick(output: IDialogOutput) {
            SettingsBackend.dismissSubscriptionGroups();
          }
        } as DialogButton
      ]
    } as DialogDescriptor)
  }

  const hasSubGroups$ = createMemo(()=>{
    return subGroups$() && subGroups$()!.length > 0;
  })
  createEffect(()=>{
    const subs = subGroups$();
    const a = subs;
  })

  let scrollContainerRef: HTMLDivElement | undefined;

  return (
    <div class={styles.container}>
      <NavigationBar isRoot={true} childrenAfter={
        <ReloadButton
          onReloadUpdate={() => reloadSubscriptions(true)}
          onReloadCache={() => reloadSubscriptions(false)}
          updateDescription="Updates the subscriptions"
          style={{ "margin-left": "24px" }}
          focusableOpts={{
            groupId: 'nav-bar',
            groupIndices: [1],
            groupType: 'horizontal',
          }}
        />
      } />
      <ScrollContainer ref={scrollContainerRef}>
        <Show when={subs$() && subs$()!.length > 0}>
          <div style="flex-shrink: 0; position: relative;">
            <div class={styles.subBar}>
              <For each={subs$()}>{(sub, i) =>
                <div 
                  class={styles.channel} 
                  onClick={() => toggleCreator(sub.channel.url)} 
                  classList={{[styles.active]: selectedCreators$().indexOf(sub.channel.url) >= 0}} 
                  use:focusable={{
                    groupEscapeTo: {
                      left: ['sidebar'],
                      down: ['subgroups', 'filters']
                    },
                    groupId: 'creators',
                    groupIndices: [i()],
                    groupType: 'horizontal',
                    onPress: () => toggleCreator(sub.channel.url) 
                  }}
                >
                  <div>
                    <img src={sub.channel.thumbnail} class={styles.channelImg} />
                    <div class={styles.sourceIcon}>
                      <img src={StateGlobal.getSourceConfig(sub.channel.id.pluginID)?.absoluteIconUrl} />
                    </div>
                  </div>
                  <div class={styles.channelText}>
                    {sub.channel.name}
                  </div>
                </div>
              }</For>
            </div>
            <Show when={!hasSubGroups$() && StateGlobal.settings$().object.subscriptions?.showSubscriptionGroups}>
              <div class={styles.subgroupBanner}>
                <div class={styles.bannerText}>
                  <div class={styles.bannerTitle}>
                    Stay organized with Subscription Groups
                  </div>
                  <div class={styles.bannerDescription}>
                    Subscription groups are your personalized way to organize and enjoy content from multiple creators.
                  </div>
                </div>
                <div style="flex-grow: 1"></div>
                <div class={styles.bannerButtons}>
                  <Button text="Create a subscription group" color="linear-gradient(267deg, #01D6E6 -100.57%, #0182E7 90.96%)"
                    onClick={() => newSubscriptionGroup()} focusableOpts={{ 
                      onPress: () => newSubscriptionGroup(),
                      groupEscapeTo: {
                        left: ['sidebar'],
                        down: ['filters'],
                        up: ['creators']
                      },
                      groupId: 'subgroups',
                      groupType: 'horizontal',
                      groupIndices: [0]
                    }} />
                  <Button text="Dismiss" color="transparant" focusColor="#FFFFFF22" style={{ border: "1px solid rgba(1, 155, 231, 0)", "margin-left": "16px" }} 
                    onClick={() => dismissSubscriptionGroups()} focusableOpts={{ 
                      onPress: () => dismissSubscriptionGroups(),
                      groupEscapeTo: {
                        left: ['sidebar'],
                        down: ['filters'],
                        up: ['creators']
                      },
                      groupId: 'subgroups',
                      groupType: 'horizontal',
                      groupIndices: [1]
                    }} />
                </div>
              </div>
            </Show>
            <Show when={hasSubGroups$()}>
              <div class={styles.subgroups}>
                <For each={subGroups$()}>{(subGroup: ISubscriptionGroup, i: Accessor<number>) => (
                  <div
                    class={styles.subgroup}
                    classList={{ [styles.active]: subGroup.id === selectedGroup$() }}
                    onClick={() => (subGroup.id === selectedGroup$()) ? setSelectedGroup(undefined) : setSelectedGroup(subGroup.id)}
                    use:focusable={{
                      groupEscapeTo: {
                        left: ['sidebar'],
                        down: ['filters'],
                        up: ['creators']
                      },
                      groupId: 'subgroups',
                      groupType: 'horizontal',
                      groupIndices: [i()],
                      onOptions: () => UIOverlay.overlayEditSubscriptionGroup(subGroup),
                      onPress: () => (subGroup.id === selectedGroup$()) ? setSelectedGroup(undefined) : setSelectedGroup(subGroup.id)
                    }}
                  >
                    <div
                      class={styles.image}
                      style={{ "background-image": `url(${proxyImageVariable(subGroup.image)})` }}
                    />
                    <img
                      class={styles.editIcon}
                      src={iconEdit}
                      onClick={(ev) => { UIOverlay.overlayEditSubscriptionGroup(subGroup); ev.stopPropagation(); }}
                    />
                    <div class={styles.name}>{subGroup.name}</div>
                  </div>
                )}</For>

                <div
                  class={styles.subgroup}
                  style="cursor: pointer"
                  onClick={() => newSubscriptionGroup()}
                  use:focusable={{ 
                    groupEscapeTo: {
                      left: ['sidebar'],
                      down: ['filters'],
                      up: ['creators']
                    },
                    groupId: 'subgroups',
                    groupType: 'horizontal',
                    groupIndices: [subGroups$()?.length ?? 0],
                    onPress: () => newSubscriptionGroup() 
                  }}
                >
                  <div class={styles.image} style={{ background: "#222" }} />
                  <div class={styles.centerText}>New Group</div>
                </div>
              </div>
            </Show>
            <Show when={!!filters}>
              <div class={styles.filters}>
                <For each={filters}>{(filter, i) =>
                  <div 
                    class={styles.filter}
                    classList={{[styles.active]: filter.active[0]()}}
                    onClick={()=>toggleFilter(i())}
                    use:focusable={{
                      groupEscapeTo: {
                        left: ['sidebar'],
                        up: ['subgroups', 'creators']
                      },
                      groupId: 'filters',
                      groupType: 'horizontal',
                      groupIndices: [i()],
                      onPress: () => toggleFilter(i()) 
                    }}
                  >
                    <div class={styles.name}>
                      {filter.name}
                    </div>
                  </div>
                }</For>
              </div>
            </Show>
            <Show when={subProgress$() > 0 && subProgress$() < 1}>
                <div style={{height: "2px", width: (subProgress$() * 100) + "%", position: "absolute", bottom: "1px", background: "linear-gradient(267deg, rgb(1, 214, 230) -100.57%, rgb(1, 130, 231) 90.96%)"}}>
                </div>
              </Show>
          </div>
          <Show when={!currentPager$() || (hasSelectedCreator$() && filterPager$.state != "ready")}>
            <LoaderGrid itemCount={18} />
          </Show>
          <Show when={currentPager$() && (!hasSelectedCreator$() || filterPager$.state == "ready")}>
            <div class={styles.content}>
              <ContentGrid pager={currentPager$()} outerContainerRef={scrollContainerRef} useCache={true} openChannelButton={true} />
            </div>
          </Show>
        </Show>
        <Show when={(!subs$() || subs$()!.length == 0) && !subs$.loading}>

          <EmptyContentView 
            icon={iconSubscriptions}
            title='You have no subscriptions'
            description='Subscribe to some creators or import them from elsewhere.'
            actions={[
              {
                icon:iconSubscriptions,
                title: "Import Subscriptions",
                action: ()=>{UIOverlay.dismiss(); UIOverlay.overlayImportSelect()}
              },
              {
                icon: iconSearch,
                title: "Search Creators",
                color: "#019BE7",
                action: ()=>{navigate("/web/search?type=" + ContentType.CHANNEL)}
              }
            ]} />
        </Show>
        <Show when={(!subs$() || subs$()!.length == 0) && subs$.loading}>
          <LoaderGrid />
        </Show>
      </ScrollContainer>
    </div>
  );
};

export default SubscriptionsPage;
