import { createContext, useContext, JSX, ParentComponent, createSignal, Accessor, batch, createMemo, createEffect, onMount } from "solid-js";
import StateGlobal from "../state/StateGlobal";
import { shuffleArray, swap } from "../utility";
import { insertRandomlyAfter, shuffleAroundIndex } from "./queueShuffle";
import { IOrderedPlatformVideo, WatchLaterBackend } from "../backend/WatchLaterBackend";
import { IPlatformVideo } from "../backend/models/content/IPlatformVideo";
import { IPlatformContent } from "../backend/models/content/IPlatformContent";
import { ContentType } from "../backend/models/ContentType";
import { Duration } from "luxon";
import { SettingsBackend } from "../backend/SettingsBackend";
import StateWebsocket from "../state/StateWebsocket";
import { DetailsBackend, IVideoLoadResult } from "../backend/DetailsBackend";
import { Pager } from "../backend/models/pagers/Pager";
import { WindowBackend } from "../backend/WindowBackend";
import { replaceUnplayedSmartMixTail } from "../utils/smartMixQueue";
import UIOverlay from "../state/UIOverlay";

export enum VideoState {
    Closed = 0,
    Maximized = 1,
    Minimized,
    Fullscreen
};

export enum VideoMode {
    Standard = 0,
    Theatre
};

export interface VideoQueueItemMeta {
    source?: string;
    sessionId?: string;
    sessionTitle?: string;
    title?: string;
    summary?: string;
    globalSummary?: string;
    transitionKind?: 'same-topic' | 'discover' | 'new-angle' | 'best-available';
    transitionLabel?: string;
    channelName?: string;
    channelThumbnail?: string;
    startSeconds?: number;
    endSeconds?: number;
}

export interface VideoContextState {
    state: VideoState;
    index?: number;
    queue?: IPlatformVideo[];
};

export interface VideoContextValue {
    id: string;
    state: Accessor<VideoState>;
    index: Accessor<number | undefined>;
    queue: Accessor<IPlatformVideo[] | undefined>;
    queueMetadata: Accessor<(VideoQueueItemMeta | undefined)[] | undefined>;
    watchLater: Accessor<IOrderedPlatformVideo[] | undefined>;
    video: Accessor<IPlatformVideo | undefined>;
    repeat: Accessor<boolean>;
    shuffle: Accessor<boolean>;
    startTime: Accessor<Duration | undefined>;
    desiredMode: Accessor<VideoMode>;
    theatrePinned: Accessor<boolean>;
    volume: Accessor<number>;
    reopenCount: Accessor<number>;
    urlOpenCount: Accessor<number>;
    bingeChannelUrl: Accessor<string | undefined>;
    minimizedVideos: Accessor<VideoContextValue[]>;
    activePlaybackVideoId: Accessor<string | undefined>;
    //queueType watch later, playlist en queue of undefined
    actions: {
        openVideo: (video: IPlatformVideo, time?: Duration, videoState?: VideoState) => void;
        openVideoByUrl: (url: string, time?: Duration, videoState?: VideoState) => void;
        setQueue: (index: number, queue: IPlatformVideo[], repeat?: boolean, shuffle?: boolean, videoState?: VideoState, time?: Duration, startTimes?: (Duration | undefined)[], metadata?: (VideoQueueItemMeta | undefined)[]) => void;
        addToQueue: (v: IPlatformVideo) => void;
        removeFromQueue: (position: number) => void;
        swapInQueue: (index1: number, index2: number) => void;
        replaceUnplayedSmartMixTail: (sessionId: string, queue: IPlatformVideo[], metadata: (VideoQueueItemMeta | undefined)[]) => boolean;
        setIndex: (index: number) => void;
        consumeAndSetIndex: (index: number) => void;
        setRepeat: (value: boolean) => void;
        setShuffle: (value: boolean) => void;
        closeVideo: () => void;
        setState: (videoState: VideoState) => void;
        refetchWatchLater: () => void;
        setDesiredMode: (mode: VideoMode) => void;
        setTheatrePinned: (pinned: boolean) => void;
        setVolume: (volume: number) => void;
        setStartTime: (startTime: Duration | undefined) => void;
        startBinge: (channelUrl: string, videos: IPlatformVideo[], pager: Pager<IPlatformContent>) => void;
        stopBinge: () => void;
        requestPlayback: () => void;
        takePreloadedVideoLoad: (url: string) => IVideoLoadResult | undefined;
    }
};

const VideoContext = createContext<VideoContextValue>();
export interface VideoContextProps {
    children: JSX.Element;
};

const noopBingeChannelUrl: Accessor<string | undefined> = () => undefined;

export const VideoProvider: ParentComponent<VideoContextProps> = (props) => {
    const [watchLater, setWatchLater] = createSignal<IOrderedPlatformVideo[]>();
    const [minimizedVideos, setMinimizedVideos] = createSignal<VideoContextValue[]>([]);
    const [activePlaybackVideoId, setActivePlaybackVideoId] = createSignal<string | undefined>();
    const [bingePager, setBingePager] = createSignal<Pager<IPlatformContent> | undefined>();
    const [bingeChannelUrl, setBingeChannelUrl] = createSignal<string | undefined>();
    const [bingeLoading, setBingeLoading] = createSignal<boolean>(false);
    let bingePagerConsumed = 0;
    let minimizedVideoId = 0;
    let mainVideo: VideoContextValue;
    let extendMainQueue: ((videos: IPlatformVideo[]) => void) | undefined;

    const contextInternals = new Map<string, {
        queueStartTimes: Accessor<(Duration | undefined)[] | undefined>;
    }>();

    const refetchWatchLater = async () => {
        const videos = await WatchLaterBackend.getAll();
        setWatchLater(videos);
    };

    const removeMinimizedVideo = (id: string) => {
        setMinimizedVideos(videos => videos.filter(v => v.id !== id));
        contextInternals.delete(id);
        if (activePlaybackVideoId() === id) {
            setActivePlaybackVideoId(undefined);
        }
    };

    const stopBinge = () => {
        batch(() => {
            setBingeChannelUrl(undefined);
            setBingePager(undefined);
        });
        bingePagerConsumed = 0;
    };

    const createVideoContext = (options: {
        id: string;
        initialState?: VideoState;
        initialIndex?: number;
        initialQueue?: IPlatformVideo[];
        initialStartTime?: Duration;
        initialQueueStartTimes?: (Duration | undefined)[];
        initialQueueMetadata?: (VideoQueueItemMeta | undefined)[];
        initialRepeat?: boolean;
        initialShuffle?: boolean;
        initialDesiredMode?: VideoMode;
        initialTheatrePinned?: boolean;
        initialVolume?: number;
        beforeReplace?: () => void;
        onClose?: (id: string) => void;
        onSetState?: (id: string, videoState: VideoState) => boolean;
        persistSettings?: boolean;
        isMain?: boolean;
    }): VideoContextValue => {
        const [baseQueue, setBaseQueue] = createSignal<IPlatformVideo[] | undefined>(options.initialQueue);
        const [shuffledQueue, setShuffledQueue] = createSignal<IPlatformVideo[] | undefined>(
            options.initialShuffle && options.initialQueue ? [ ...options.initialQueue ] : undefined
        );
        const [queueStartTimes, setQueueStartTimes] = createSignal<(Duration | undefined)[] | undefined>(options.initialQueueStartTimes);
        const [queueMetadata, setQueueMetadata] = createSignal<(VideoQueueItemMeta | undefined)[] | undefined>(options.initialQueueMetadata);
        const [index, setIndex] = createSignal<number | undefined>(options.initialIndex);
        const [startTime, setStartTime] = createSignal<Duration | undefined>(options.initialStartTime);
        const [state, setState] = createSignal<VideoState>(options.initialState ?? VideoState.Closed);
        const [repeat, setRepeat] = createSignal<boolean>(options.initialRepeat ?? false);
        const [desiredMode, setDesiredModeInternal] = createSignal<VideoMode>(options.initialDesiredMode ?? VideoMode.Theatre);
        const [theatrePinned, setTheatrePinnedInternal] = createSignal<boolean>(options.initialTheatrePinned ?? true);
        const [volume, setVolumeInternal] = createSignal<number>(options.initialVolume ?? 1);
        const [reopenCount, setReopenCount] = createSignal(0);
        const [urlOpenCount, setUrlOpenCount] = createSignal(0);
        const shuffle = () => shuffledQueue() !== undefined;
        const queue = createMemo(() => shuffledQueue() ?? baseQueue());

        // Kept until the view takes it; valid only while its load is still the newest request.
        let preloadedVideoLoad: IVideoLoadResult | undefined;

        contextInternals.set(options.id, { queueStartTimes });

        const video = createMemo(() => {
            const q = queue();
            const i = index();
            if (!q || i === undefined || i < 0 || i >= q.length) {
                return undefined;
            }

            return q[i];
        });

        const setVideoState = (videoState: VideoState) => {
            if (options.onSetState?.(options.id, videoState)) {
                return;
            }

            setState(videoState);
        };

        const openVideo = (v: IPlatformVideo, time?: Duration, videoState?: VideoState) => {
            if (WindowBackend.consumeCmdClick() && v.url) {
                WindowBackend.openInNewWindow({ url: v.url })
                    .catch(e => console.warn("Failed to open video in new window", e));
                return;
            }
            options.beforeReplace?.();
            const desiredVideoState = videoState ?? VideoState.Maximized;
            batch(() => {
                setIndex(0);
                setStartTime(time);
                setQueueStartTimes(time ? [time] : undefined);
                setQueueMetadata(undefined);
                setBaseQueue([ v ]);
                setShuffledQueue(undefined);
                if (state() !== desiredVideoState)
                    setVideoState(desiredVideoState);
            });
        };

        const openVideoByUrl = async (url: string, time?: Duration, videoState?: VideoState) => {
            if (WindowBackend.consumeCmdClick() && url) {
                WindowBackend.openInNewWindow({ url })
                    .catch(e => console.warn("Failed to open video in new window", e));
                return;
            }
            options.beforeReplace?.();
            const desiredVideoState = videoState ?? VideoState.Maximized;
            if (state() !== desiredVideoState)
                setVideoState(desiredVideoState);
            const requestId = DetailsBackend.nextVideoRequestId();
            setUrlOpenCount(count => count + 1);
            let videoLoadResult: IVideoLoadResult;
            try {
                videoLoadResult = await DetailsBackend.videoLoad(url, requestId);
            } catch (error) {
                if (index() !== undefined && DetailsBackend.isNewestVideoRequest(requestId)) {
                    // The failed load released the open video's play token, so the view loads it again.
                    setReopenCount(count => count + 1);
                }
                throw error;
            }
            if (videoLoadResult.superseded) {
                return;
            }

            const openVideoUrl = video()?.backendUrl ?? video()?.url;
            const loadedVideoUrl = videoLoadResult.video.backendUrl ?? videoLoadResult.video.url;
            preloadedVideoLoad = videoLoadResult;
            batch(() => {
                setIndex(0);
                setStartTime(time);
                setQueueStartTimes(time ? [time] : undefined);
                setQueueMetadata(undefined);
                setBaseQueue([ videoLoadResult.video ]);
                setShuffledQueue(undefined);
                if (openVideoUrl !== undefined && openVideoUrl === loadedVideoUrl) {
                    // The load replaced the open video's sources, but the details view only reloads when the URL changes.
                    setReopenCount(count => count + 1);
                }
            });
        };

        const takePreloadedVideoLoad = (url: string): IVideoLoadResult | undefined => {
            const preloaded = preloadedVideoLoad;
            if (!preloaded || preloaded.requestId === undefined || !DetailsBackend.isNewestVideoRequest(preloaded.requestId)) {
                preloadedVideoLoad = undefined;
                return undefined;
            }

            if ((preloaded.video.backendUrl ?? preloaded.video.url) !== url) {
                return undefined;
            }

            preloadedVideoLoad = undefined;
            return preloaded;
        };

        const sq = (targetIndex: number, nextQueue: IPlatformVideo[], nextRepeat?: boolean, nextShuffle?: boolean, videoState?: VideoState, time?: Duration, startTimes?: (Duration | undefined)[], metadata?: (VideoQueueItemMeta | undefined)[]) => {
            if (targetIndex < 0 || targetIndex >= nextQueue.length) {
                console.error("index not valid for queue", { index: targetIndex, queue: nextQueue });
                return;
            }

            options.beforeReplace?.();
            const desiredVideoState = videoState ?? VideoState.Maximized;
            const videos = [ ...nextQueue ];
            const normalizedStartTimes = startTimes?.slice(0, videos.length);
            const normalizedMetadata = metadata?.slice(0, videos.length);
            batch(() => {
                setBaseQueue(videos);
                if (nextShuffle === true) {
                    setShuffledQueue(shuffleArray([ ...videos ]));
                    setIndex(0);
                    setQueueStartTimes(undefined);
                    setQueueMetadata(undefined);
                    setStartTime(time);
                } else {
                    setShuffledQueue(undefined);
                    setIndex(targetIndex);
                    setQueueStartTimes(normalizedStartTimes);
                    setQueueMetadata(normalizedMetadata);
                    setStartTime(normalizedStartTimes?.[targetIndex] ?? time);
                }
                if (nextRepeat !== undefined)
                    setRepeat(nextRepeat);
                if (state() !== desiredVideoState)
                    setVideoState(desiredVideoState);
            });
        };

        const addToQueue = (nextVideo: IPlatformVideo) => {
            const currentIndex = index();
            if (currentIndex === undefined) {
                openVideo(nextVideo);
                return;
            }

            const base = baseQueue() ?? [];
            if (base.some(item => item.url === nextVideo.url)) {
                UIOverlay.toast("Already queued");
                return;
            }

            batch(() => {
                setBaseQueue([ ...base, nextVideo ]);
                const shuffled = shuffledQueue();
                if (shuffled) {
                    setShuffledQueue(insertRandomlyAfter(shuffled, currentIndex, nextVideo));
                }
                setQueueStartTimes(prev => prev ? [...prev, undefined] : undefined);
                setQueueMetadata(prev => prev ? [...prev, undefined] : undefined);
            });

            const name = nextVideo.name.length > 20 ? nextVideo.name.substring(0, 20) + "..." : nextVideo.name;
            UIOverlay.toast("Queued [" + name + "]");
        };

        const removeFromQueue = (position: number) => {
            const currentIndex = index();
            const activeQueue = queue();
            if (currentIndex === undefined || !activeQueue || position < 0 || position >= activeQueue.length) {
                return;
            }

            const removedVideo = activeQueue[position];
            const remaining = activeQueue.slice(0, position).concat(activeQueue.slice(position + 1));
            batch(() => {
                if (shuffledQueue()) {
                    const base = baseQueue() ?? [];
                    const basePosition = base.indexOf(removedVideo);
                    setShuffledQueue(remaining);
                    setBaseQueue(basePosition >= 0 ? base.slice(0, basePosition).concat(base.slice(basePosition + 1)) : base);
                } else {
                    setBaseQueue(remaining);
                    setQueueStartTimes(prev => prev ? prev.slice(0, position).concat(prev.slice(position + 1)) : undefined);
                    setQueueMetadata(prev => prev ? prev.slice(0, position).concat(prev.slice(position + 1)) : undefined);
                }

                const newIndex = currentIndex > position ? currentIndex - 1 : currentIndex;
                setIndex(Math.min(newIndex, remaining.length - 1));
                if (position === currentIndex) {
                    setStartTime(undefined);
                }
            });
        };

        const swapInQueue = (index1: number, index2: number) => {
            const activeQueue = queue();
            if (!activeQueue || index1 < 0 || index2 < 0 || index1 >= activeQueue.length || index2 >= activeQueue.length) {
                return;
            }

            batch(() => {
                if (shuffledQueue()) {
                    setBaseQueue(activeQueue);
                    setShuffledQueue(undefined);
                } else {
                    const st = queueStartTimes();
                    if (st && index1 < st.length && index2 < st.length) {
                        const nextSt = [ ...st ];
                        swap(nextSt, index1, index2);
                        setQueueStartTimes(nextSt);
                    }
                    const md = queueMetadata();
                    if (md && index1 < md.length && index2 < md.length) {
                        const nextMd = [ ...md ];
                        swap(nextMd, index1, index2);
                        setQueueMetadata(nextMd);
                    }
                }

                // Swapped in place on purpose: VirtualDragDropList tracks rows by index mid-drag,
                // and a new array reference would make it remap them before applying the swap.
                swap(activeQueue, index1, index2);

                const currentIndex = index();
                if (currentIndex === index1) {
                    setIndex(index2);
                } else if (currentIndex === index2) {
                    setIndex(index1);
                }
            });
        };

        const setShuffle = (value: boolean) => {
            const base = baseQueue();
            const currentVideo = video();
            if (!base || !currentVideo) {
                return;
            }

            const baseIndex = base.indexOf(currentVideo);
            batch(() => {
                setShuffledQueue(value ? shuffleAroundIndex(base, baseIndex) : undefined);
                setIndex(baseIndex);
            });
        };

        const replaceSmartMixTail = (sessionId: string, nextQueue: IPlatformVideo[], nextMetadata: (VideoQueueItemMeta | undefined)[]) => {
            const replacement = replaceUnplayedSmartMixTail(queue(), queueMetadata(), index(), sessionId, nextQueue, nextMetadata);
            if (!replacement) return false;
            batch(() => {
                setBaseQueue(replacement.queue);
                setShuffledQueue(undefined);
                setQueueMetadata(replacement.metadata);
            });
            return true;
        };

        const consumeAndSetIndex = (targetIndex: number) => {
            const currentIndex = index();
            const currentQueue = queue();
            if (currentIndex === undefined || !currentQueue || targetIndex === currentIndex) return;
            const removedVideo = currentQueue[currentIndex];
            const newQueue = currentQueue.filter((_, i) => i !== currentIndex);
            const newIndex = targetIndex > currentIndex ? targetIndex - 1 : targetIndex;
            const newStartTimes = queueStartTimes()?.filter((_, i) => i !== currentIndex);
            const newMetadata = queueMetadata()?.filter((_, i) => i !== currentIndex);
            const resolvedIndex = Math.max(0, Math.min(newIndex, newQueue.length - 1));
            batch(() => {
                if (shuffledQueue()) {
                    const base = baseQueue() ?? [];
                    const basePos = base.indexOf(removedVideo);
                    setShuffledQueue(newQueue);
                    setBaseQueue(basePos >= 0 ? base.filter((_, i) => i !== basePos) : base);
                } else {
                    setBaseQueue(newQueue);
                }
                setIndex(resolvedIndex);
                setQueueStartTimes(newStartTimes);
                setQueueMetadata(newMetadata);
                setStartTime(newStartTimes?.[resolvedIndex]);
            });
        };

        const closeVideo = () => {
            if (options.isMain && (index() !== undefined || DetailsBackend.isNewestVideoLoadPending())) {
                DetailsBackend.videoClose().catch((error) => console.warn("Failed to release the playback tracker", error));
            }
            batch(() => {
                setIndex(undefined);
                setBaseQueue(undefined);
                setShuffledQueue(undefined);
                setQueueStartTimes(undefined);
                setQueueMetadata(undefined);
                setStartTime(undefined);
                setState(VideoState.Closed);
                if (activePlaybackVideoId() === options.id) {
                    setActivePlaybackVideoId(undefined);
                }
                if (options.isMain) {
                    stopBinge();
                }
                options.onClose?.(options.id);
            });
        };

        const setDesiredMode = (mode: VideoMode) => {
            setDesiredModeInternal(mode);
            if (options.persistSettings) {
                SettingsBackend.persistSet("desiredMode", mode);
            }
        };

        const setTheatrePinned = (pinned: boolean) => {
            setTheatrePinnedInternal(pinned);
            if (options.persistSettings) {
                SettingsBackend.persistSet("theatrePinned", pinned);
            }
        };

        const setVolume = (nextVolume: number) => {
            setVolumeInternal(nextVolume);
            if (options.persistSettings) {
                SettingsBackend.persistSet("volume", nextVolume);
            }
        };

        const startBinge = (channelUrl: string, videos: IPlatformVideo[], pager: Pager<IPlatformContent>) => {
            if (!options.isMain || videos.length === 0) return;
            bingePagerConsumed = pager.data.length;
            batch(() => {
                setBingeChannelUrl(channelUrl);
                setBingePager(pager);
                sq(0, videos);
            });
        };

        if (options.isMain) {
            extendMainQueue = (videos: IPlatformVideo[]) => {
                batch(() => {
                    setBaseQueue(prev => [ ...(prev ?? []), ...videos ]);
                    const shuffled = shuffledQueue();
                    if (shuffled) {
                        setShuffledQueue([ ...shuffled, ...videos ]);
                    }
                    setQueueStartTimes(prev => prev ? [ ...prev, ...videos.map(() => undefined) ] : undefined);
                    setQueueMetadata(prev => prev ? [ ...prev, ...videos.map(() => undefined) ] : undefined);
                });
            };
        }

        return {
            id: options.id,
            index,
            queue,
            queueMetadata,
            watchLater,
            state,
            repeat,
            shuffle,
            video,
            startTime,
            desiredMode,
            theatrePinned,
            volume,
            reopenCount,
            urlOpenCount,
            bingeChannelUrl: options.isMain ? bingeChannelUrl : noopBingeChannelUrl,
            minimizedVideos,
            activePlaybackVideoId,
            actions: {
                setIndex: (i: number) => {
                    batch(() => {
                        setIndex(i);
                        setStartTime(queueStartTimes()?.[i]);
                    });
                },
                consumeAndSetIndex,
                openVideo,
                openVideoByUrl,
                setQueue: sq,
                closeVideo,
                addToQueue,
                removeFromQueue,
                swapInQueue,
                replaceUnplayedSmartMixTail: replaceSmartMixTail,
                setState: setVideoState,
                setRepeat,
                setShuffle,
                setDesiredMode,
                setTheatrePinned,
                setVolume,
                refetchWatchLater,
                setStartTime,
                startBinge,
                stopBinge: options.isMain ? stopBinge : () => {},
                requestPlayback: () => setActivePlaybackVideoId(options.id),
                takePreloadedVideoLoad
            }
        };
    };

    const promoteMinimizedVideo = (id: string, videoState: VideoState) => {
        const minimizedVideo = minimizedVideos().find(v => v.id === id);
        const q = minimizedVideo?.queue();
        const i = minimizedVideo?.index();
        if (!minimizedVideo || !q || i === undefined) {
            return false;
        }

        const internals = contextInternals.get(id);
        batch(() => {
            mainVideo.actions.setDesiredMode(minimizedVideo.desiredMode());
            mainVideo.actions.setTheatrePinned(minimizedVideo.theatrePinned());
            mainVideo.actions.setVolume(minimizedVideo.volume());
            mainVideo.actions.setQueue(
                i,
                q,
                minimizedVideo.repeat(),
                minimizedVideo.shuffle(),
                videoState,
                minimizedVideo.startTime(),
                internals?.queueStartTimes(),
                minimizedVideo.queueMetadata()
            );
            removeMinimizedVideo(id);
        });
        return true;
    };

    const archiveMainVideoIfMinimized = () => {
        if (!mainVideo || mainVideo.state() !== VideoState.Minimized) {
            return;
        }

        const q = mainVideo.queue();
        const i = mainVideo.index();
        if (!q || i === undefined) {
            return;
        }

        const mainInternals = contextInternals.get("main");
        const id = `minimized-${++minimizedVideoId}`;
        const minimizedVideo = createVideoContext({
            id,
            initialState: VideoState.Minimized,
            initialIndex: i,
            initialQueue: [ ... q ],
            initialStartTime: mainVideo.startTime(),
            initialQueueStartTimes: mainInternals?.queueStartTimes() ? [ ... mainInternals.queueStartTimes()! ] : undefined,
            initialQueueMetadata: mainVideo.queueMetadata() ? [ ... mainVideo.queueMetadata()! ] : undefined,
            initialRepeat: mainVideo.repeat(),
            initialShuffle: mainVideo.shuffle(),
            initialDesiredMode: mainVideo.desiredMode(),
            initialTheatrePinned: mainVideo.theatrePinned(),
            initialVolume: mainVideo.volume(),
            onClose: removeMinimizedVideo,
            onSetState: (minimizedId, nextState) => {
                if (nextState === VideoState.Maximized || nextState === VideoState.Fullscreen) {
                    return promoteMinimizedVideo(minimizedId, nextState);
                }
                return false;
            }
        });
        setMinimizedVideos(videos => [ ... videos, minimizedVideo ]);
    };

    mainVideo = createVideoContext({
        id: "main",
        beforeReplace: archiveMainVideoIfMinimized,
        persistSettings: true,
        isMain: true
    });

    createEffect(() => {
        const q = mainVideo.queue();
        const i = mainVideo.index();
        const pager = bingePager();
        if (!q || i === undefined || !pager || bingeLoading()) return;
        if (q.length - 1 - i >= 5) return;
        if (!pager.hasMore) return;
        setBingeLoading(true);
        const beforeLength = pager.data.length;
        pager.nextPage()
            .then(() => {
                if (bingePager() !== pager || mainVideo.queue() === undefined) return;
                const newItems = (pager.data as IPlatformContent[]).slice(bingePagerConsumed);
                bingePagerConsumed = pager.data.length;
                if (pager.data.length === beforeLength) return;
                const videos = newItems.filter((v): v is IPlatformVideo => v?.contentType === ContentType.MEDIA);
                if (videos.length > 0) {
                    extendMainQueue?.(videos);
                }
            })
            .catch(() => {})
            .finally(() => setBingeLoading(false));
    });

    onMount(async () => {
        await refetchWatchLater();
    });

    StateWebsocket.registerHandlerNew("WatchLaterChanged", () => {
        refetchWatchLater();
    }, "videoProvider");

    SettingsBackend.persistGet("desiredMode", VideoMode.Theatre).then((r: VideoMode) => mainVideo.actions.setDesiredMode(r)).catch(e => console.error("Failed to get persistent setting 'desiredMode'.", e));
    SettingsBackend.persistGet("theatrePinned", true).then((r: boolean) => mainVideo.actions.setTheatrePinned(r)).catch(e => console.error("Failed to get persistent setting 'theatrePinned'.", e));
    SettingsBackend.persistGet("volume", 1).then((r: number) => mainVideo.actions.setVolume(r)).catch(e => console.error("Failed to get persistent setting 'volume'.", e));

    SettingsBackend.persistGet("playQueue", null).then((r: any) => {
        if (StateGlobal.settings$()?.object?.playback?.persistQueue === false) return;
        if (!r || !Array.isArray(r.queue) || r.queue.length === 0) return;
        mainVideo.actions.setQueue(
            typeof r.index === 'number' ? r.index : 0,
            r.queue,
            typeof r.repeat === 'boolean' ? r.repeat : undefined,
            typeof r.shuffle === 'boolean' ? r.shuffle : undefined
        );
    }).catch(e => console.error("Failed to get persistent setting 'playQueue'.", e));

    createEffect(() => {
        const q = mainVideo.queue();
        const i = mainVideo.index();
        const r = mainVideo.repeat();
        const s = mainVideo.shuffle();
        if (StateGlobal.settings$()?.object?.playback?.persistQueue === false) return;
        const payload = (q && q.length > 0) ? { queue: q, index: i, repeat: r, shuffle: s } : null;
        SettingsBackend.persistSet("playQueue", payload).catch(e => console.warn("Failed to persist playQueue", e));
    });

    return (
        <VideoContext.Provider value={mainVideo}>
            {props.children}
        </VideoContext.Provider>
    );
}

export function useVideo() { return useContext(VideoContext); }
