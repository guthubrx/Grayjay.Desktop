import { Component, For, Index, JSX, Show, createEffect, createMemo, createSignal, onCleanup, onMount, untrack } from "solid-js";
import styles from './index.module.css';
import { scoreToColor, scoreToRgb, rgbString, mixRgb } from "../../../state/StateXRay";
import { DateTime, Duration } from "luxon";
import play from '../../../assets/icons/icon_32_play.svg';
import pause from '../../../assets/icons/icon32_pause.svg';
import iconNext from '../../../assets/icons/icon24_next.svg';
import ic_volume from '../../../assets/icons/ic_volume.svg';
import ic_mute from '../../../assets/icons/ic_mute.svg';
import fullscreen from '../../../assets/icons/icon_32_fullscreen.svg';
import cast from '../../../assets/icons/icon_32_cast.svg';
import settings from '../../../assets/icons/icon_32_settings.svg';
import minimize from '../../../assets/icons/icon_32_minimize.svg';
import iconTheatre from '../../../assets/icons/icon_theatre.svg';
import iconSmartPrevious from '../../../assets/icons/chevron_backward_24dp_FFFFFF_FILL0_wght300_GRAD0_opsz24.svg';
import iconSmartNext from '../../../assets/icons/chevron_right_24dp_FFFFFF_FILL0_wght300_GRAD0_opsz24.svg';
import iconSidebarOpen from '../../../assets/icons/sidebar-open.svg';
import iconSidebarClose from '../../../assets/icons/sidebar-close.svg';
import { dateFromAny, formatDuration } from "../../../utility";
import { useCasting } from "../../../contexts/Casting";
import { Event0 } from "../../../utility/Event";
import { ChapterType, IChapter } from "../../../backend/models/contentDetails/IChapter";
import { IPlatformVideoDetails } from "../../../backend/models/contentDetails/IPlatformVideoDetails";
import { IVideoHighlightPromotionSegment } from "../../../backend/models/highlights/IVideoHighlightPromotionSegment";
import { IVideoHighlightSegment } from "../../../backend/models/highlights/IVideoHighlightSegment";
import SeekThumbnailView from "../SeekThumbnailView";
const SMART_CHAPTER_TOOLTIP_WIDTH = 340;
export type SmartChapterFilter = "video" | "smart" | "good" | "top" | "strong";

export interface PlayerControlsProps {
    duration: Duration;
    position: Duration;
    positionBuffered: Duration;
    isPlaying: boolean;
    isLive?: boolean;
    video?: IPlatformVideoDetails,
    onSkip: ()=>void;
    onSetScrubbing?: (scrubbing: boolean) => void;
    onSetPosition?: (position: Duration) => void;
    onSetIsChangingVolume?: (isChangingVolume: boolean) => void;
    onSetVolume?: (volume: number) => void;
    handleFullscreen?: () => void;
    handleEscape?: () => void;
    handleMinimize?: () => void;
    handlePause?: ()=>void;
    handlePlay?: ()=>void;
    handleTheatre?: () => void;
    handleToggleVolume?: () => void;
    onInteraction?: () => void;
    onToggleSubtitles?: () => void;
    onOpenSearch?: () => void;
    onPreviousChapter?: () => void;
    onNextChapter?: () => void;
    onPreviousVideo?: () => void;
    onNextVideo?: () => void;
    hasNextVideo?: boolean;
    onSingleFrameForward?: () => void;
    onSingleFrameBackward?: () => void;
    onIncreasePlaybackSpeed?: () => void;
    onDecreasePlaybackSpeed?: () => void;
    children: JSX.Element;
    volume?: number;
    buttons?: JSX.Element;
    handleSettingsMenu?: (el: HTMLElement|undefined) => void;
    eventMoved?: Event0;
    chapters?: IChapter[];
    smartChapterSegments?: IVideoHighlightSegment[];
    smartChapterIndexStatus?: "queued" | "running" | "done" | "error" | "skipped";
    smartChapterIndexError?: string;
    promotionSegments?: IVideoHighlightPromotionSegment[];
    activeSmartChapterIndex?: number;
    smartChapterFilter?: SmartChapterFilter;
    onSetSmartChapterFilter?: (filter: SmartChapterFilter) => void;
    onPreviousSmartChapter?: () => void;
    onNextSmartChapter?: () => void;
    hasPreviousSmartChapter?: boolean;
    hasNextSmartChapter?: boolean;
    xRayOpen?: boolean;
    onToggleXRay?: () => void;
    leftButtonContainerStyle?: JSX.CSSProperties;
    rightButtonContainerStyle?: JSX.CSSProperties;
    // Ne montre que la barre de progression (heatmap), boutons/dégradé masqués.
    barOnly?: boolean;
    barOnlyOffset?: number;   // px : de combien la barre descend en mode "seule"
    barOnlyOpacity?: number;  // 0..1 : transparence de la barre en mode "seule"
};

const PlayerControlsView: Component<PlayerControlsProps> = (props) => {
    const casting = useCasting();

    let progressBar: HTMLDivElement | undefined;
    let volumeBar: HTMLDivElement | undefined;
    let settingsButton: HTMLElement | undefined;
    let containerRef: HTMLDivElement | undefined;
    let scrubbing = false;
    let changingVolume = false;

    // Ordre thermomètre : chaud/sélectif en haut, froid/large en bas.
    const smartChapterFilterOptions: { id: SmartChapterFilter; label: string; description: string; }[] = [
        { id: "top", label: "Top", description: "Top picks" },
        { id: "strong", label: "Strong", description: "Strong moments" },
        { id: "good", label: "Good", description: "Good moments" },
        { id: "smart", label: "Smart", description: "All Smart Chapters" },
        { id: "video", label: "All", description: "Full video" },
    ];

    const [progressBarChapterHovering$, setProgressBarChapterHovering] = createSignal<number>();
    const [progressBarSmartChapterHovering$, setProgressBarSmartChapterHovering] = createSignal(-1);
    const [smartChapterHoverPercent$, setSmartChapterHoverPercent] = createSignal(50);
    const [smartChapterFilterMenuOpen$, setSmartChapterFilterMenuOpen] = createSignal(false);
    const [seekHover, setSeekHover] = createSignal<{ positionMs: number; left: number }>();

    const updateSeekHover = (e: MouseEvent) => {
        const d = progressBarDimensions();
        const duration = props.duration.as("milliseconds");
        if (props.isLive || !Number.isFinite(duration) || duration <= 0 || d.width <= 0) return;
        const offset = Math.min(d.width, Math.max(0, e.clientX - d.left));
        setSeekHover({
            positionMs: Math.min(duration - 1, offset / d.width * duration),
            left: d.offsetLeft + Math.max(Math.min(80, d.width / 2), Math.min(d.width - 80, offset))
        });
    };

    const [progressBarDimensions, setProgressBarDimensions] = createSignal({left: 0, width: 0, offsetLeft: 0});
    const calculateWidth = (current: Duration, total: Duration, progressBarWidth: number) => {
        return total.as('milliseconds') === 0 
            ? 0 
            : Math.min(1, (current.as('milliseconds') / total.as('milliseconds'))) * progressBarWidth;
    };

    const startScrubbing = (e: MouseEvent) => {
        updateSeekHover(e);
        scrubbing = true;
        props.onSetScrubbing?.(scrubbing);
        props.onInteraction?.();
        e.stopPropagation();
        e.preventDefault();
    };

    const startChangingVolume = (e: MouseEvent) => {
        changingVolume = true;
        props.onSetIsChangingVolume?.(changingVolume);
        props.onInteraction?.();
        e.stopPropagation();
        e.preventDefault();
    };

    const scrub = (e: MouseEvent) => {
        if (scrubbing && progressBar) {
            const d = untrack(progressBarDimensions);
            const positionFraction = (e.x - d.left) / d.width;
            const scrubPosition = Duration.fromMillis(positionFraction * props.duration.as("milliseconds"));
            props.onSetPosition?.(scrubPosition);
            props.onInteraction?.();
        }
    };

    const changeVolume = (e: MouseEvent) => {
        if (changingVolume && volumeBar) {
            const boundingRect = volumeBar?.getBoundingClientRect();
            const volume = (e.x - boundingRect.left) / 72;
            props.onSetVolume?.(Math.min(Math.max(0, volume), 1));
            props.onInteraction?.();
        }
    };

    const stopScrubbing = (e: MouseEvent) => {
        if (scrubbing && progressBar) {
            scrub(e);
            scrubbing = false;
            props.onSetScrubbing?.(scrubbing);
            props.onInteraction?.();
        }
        e.stopPropagation();
        e.preventDefault();
    };

    const stopChangingVolume = (e: MouseEvent) => {
        if (changingVolume && volumeBar) {
            changeVolume(e);
            changingVolume = false;
            props.onSetIsChangingVolume?.(changingVolume);
            props.onInteraction?.();
        }
        e.stopPropagation();
        e.preventDefault();
    };

    const onMouseOut = (e: MouseEvent) => {
        setSeekHover(undefined);
        stopScrubbing(e);
        stopChangingVolume(e);
        setProgressBarChapterHovering(-1);
        setProgressBarSmartChapterHovering(-1);
    }
    const onMouseMove = (e: MouseEvent) => {
        updateSeekHover(e);
        scrub(e);
        changeVolume(e);
        props.onInteraction?.();
        e.stopPropagation();
        e.preventDefault();
        
        //Required due to mutually exclusive HTML behavior of hover & mouse events.
        const interactiveContainer = e.target as HTMLElement;
        const interactiveBounds = interactiveContainer.getBoundingClientRect();
        const middleY = interactiveBounds.top + interactiveBounds.height / 2;
        const elements = document.elementsFromPoint(e.clientX, middleY);
        const chapterElement = elements.find(x=>x.classList.contains(styles.progressBarChapter));
        const chapterIndex = (!chapterElement) ? -1 : Array.prototype.indexOf.call(chapterElement.parentNode?.children, chapterElement);
        setProgressBarChapterHovering(chapterIndex);

        const progressBounds = untrack(progressBarDimensions);
        const durationSeconds = untrack(durationSeconds$);
        if (progressBounds.width <= 0 || durationSeconds <= 0) {
            setProgressBarSmartChapterHovering(-1);
            return;
        }

        const pointerFraction = Math.max(0, Math.min(1, (e.clientX - progressBounds.left) / progressBounds.width));
        const pointerSeconds = pointerFraction * durationSeconds;
        const smartChapterIndex = untrack(smartChapterSegments$).findIndex(segment =>
            segment.start <= pointerSeconds && segment.end > pointerSeconds
        );

        setSmartChapterHoverPercent(pointerFraction * 100);
        setProgressBarSmartChapterHovering(smartChapterIndex);
    };

    const onPause = (e: MouseEvent) => {
        if(props.handlePause)
            props.handlePause();
        
        e.stopPropagation();
        e.preventDefault();
    };

    const onToggleVolume = (e: MouseEvent) => {
        if(props.handleToggleVolume)
            props.handleToggleVolume();
        
        e.stopPropagation();
        e.preventDefault();
    };
    const onPlay = (e: MouseEvent) => {
        if(props.handlePlay)
            props.handlePlay();

        e.stopPropagation();
        e.preventDefault();
    };

    const onNext = (e: MouseEvent) => {
        props.onNextVideo?.();
        e.stopPropagation();
        e.preventDefault();
    };

    const onPreviousSmartChapter = (e: MouseEvent) => {
        props.onPreviousSmartChapter?.();
        props.onInteraction?.();
        e.stopPropagation();
        e.preventDefault();
    };

    const onNextSmartChapter = (e: MouseEvent) => {
        props.onNextSmartChapter?.();
        props.onInteraction?.();
        e.stopPropagation();
        e.preventDefault();
    };

    const onToggleXRay = (e: MouseEvent) => {
        props.onToggleXRay?.();
        props.onInteraction?.();
        e.stopPropagation();
        e.preventDefault();
    };

    // Ferme le menu filtre quand on clique en dehors.
    let smartChapterNavRef: HTMLDivElement | undefined;
    createEffect(() => {
        if (!smartChapterFilterMenuOpen$()) return;
        const onDocMouseDown = (ev: MouseEvent) => {
            if (smartChapterNavRef && !smartChapterNavRef.contains(ev.target as Node))
                setSmartChapterFilterMenuOpen(false);
        };
        document.addEventListener("mousedown", onDocMouseDown);
        onCleanup(() => document.removeEventListener("mousedown", onDocMouseDown));
    });

    const onSmartChapterFilterMenu = (e: MouseEvent) => {
        setSmartChapterFilterMenuOpen(!smartChapterFilterMenuOpen$());
        props.onInteraction?.();
        e.stopPropagation();
        e.preventDefault();
    };

    const onSetSmartChapterFilter = (filter: SmartChapterFilter, e: MouseEvent) => {
        props.onSetSmartChapterFilter?.(filter);
        setSmartChapterFilterMenuOpen(false);
        props.onInteraction?.();
        e.stopPropagation();
        e.preventDefault();
    };

    const onFullscreen = (e: MouseEvent) => {
        if (props.handleFullscreen)
            props.handleFullscreen();
        e.stopPropagation();
        e.preventDefault();
    };

    const onTheatre = (e: MouseEvent) => {
        if (props.handleTheatre)
            props.handleTheatre();
        e.stopPropagation();
        e.preventDefault();
    };

    const onSettings = (e: MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();

        props.handleSettingsMenu?.(settingsButton);
    };

    const onPopOut = (e: MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
    };

    const onCast = (e: MouseEvent) => {
        casting?.actions.open();
        e.stopPropagation();
        e.preventDefault();
    };

    const updateProgressBar = () => {
        const boundingRect = progressBar?.getBoundingClientRect();
        setProgressBarDimensions({
            width: boundingRect?.width ?? 0,
            left: boundingRect?.left ?? 0,
            offsetLeft: progressBar?.offsetLeft ?? 0,
        });
    };

    requestAnimationFrame(() => {
        updateProgressBar();
    });

    const resizeObserver = new ResizeObserver(entries => {
        updateProgressBar();
    });

    onMount(() => {
        document.addEventListener("keydown", handleKeyDown);
        document.addEventListener("keyup", handleKeyUp);

        resizeObserver.observe(containerRef!);
        props.eventMoved?.register(() => {
            updateProgressBar();
        }, this);
    });

    onCleanup(() => {
        document.removeEventListener("keydown", handleKeyDown);
        document.removeEventListener("keyup", handleKeyUp);
        resizeObserver.unobserve(containerRef!);
        props.eventMoved?.unregister(this);
        resizeObserver.disconnect();
    });

    const currentChapter$ = createMemo(()=>{
        return props.chapters?.find(x=>x.timeStart < (props.position.milliseconds / 1000) && x.timeEnd > (props.position.milliseconds / 1000));
    });
    const currentChapterProgress$ = createMemo(()=>{
        const currentChapter = currentChapter$();
        if(currentChapter) {
            const progress = (props.position.milliseconds / 1000) - currentChapter.timeStart;
            return progress / (currentChapter.timeEnd - currentChapter.timeStart); 
        }
        return 0;
    });
    const isSkippable$ = createMemo(()=>{
        const chapter = currentChapter$();
        if(!chapter)
            return false;
        return chapter.type == ChapterType.SKIP || chapter.type == ChapterType.SKIPPABLE;
    });

    //TODO: Fix font on duration timestamp
    //TODO: onMouseUp is not properly working
    //TODO: Ommit hours when hours are 0
    //TODO: Double click fullscreen
    //TODO: Convert button to button lists left and right (41px from right, 32px space between buttons)

    //TODO: Just use percentages positions/widths with a correct outer container? width = (position / duration * 100) + "%";
    //TODO: Requires no memos or re-calculations on resizing.
    const progressWidth = createMemo(() => calculateWidth(props.position, props.duration, progressBarDimensions().width));
    const bufferWidth = createMemo(() => calculateWidth(props.positionBuffered, props.duration, progressBarDimensions().width));
    const progressHandleLeft = createMemo(() => progressWidth() + progressBarDimensions().offsetLeft);
    const durationSeconds$ = createMemo(() => props.duration.as("seconds"));
    const smartChapterSegments$ = createMemo(() => {
        const durationSeconds = durationSeconds$();
        if (durationSeconds <= 0)
            return [];

        return (props.smartChapterSegments ?? [])
            .filter(segment => segment.end > segment.start)
            .map(segment => ({
                ...segment,
                start: Math.max(0, Math.min(durationSeconds, segment.start)),
                end: Math.max(0, Math.min(durationSeconds, segment.end))
            }))
            .filter(segment => segment.end > segment.start);
    });
    const promotionSegments$ = createMemo(() => {
        const durationSeconds = durationSeconds$();
        if (durationSeconds <= 0)
            return [];

        return (props.promotionSegments ?? [])
            .filter(segment => segment.end > segment.start)
            .map(segment => ({
                ...segment,
                start: Math.max(0, Math.min(durationSeconds, segment.start)),
                end: Math.max(0, Math.min(durationSeconds, segment.end))
            }))
            .filter(segment => segment.end > segment.start);
    });
    const smartChapterStyle = (segment: IVideoHighlightSegment, index: number) => {
        const durationSeconds = durationSeconds$();
        if (durationSeconds <= 0)
            return {};

        const left = (segment.start / durationSeconds) * 100;
        const width = ((segment.end - segment.start) / durationSeconds) * 100;
        // Blending : la couleur au bord d'un segment est la moyenne avec son voisin,
        // donc deux segments adjacents se rejoignent sur la même teinte (transition
        // douce plutôt qu'une démarcation nette).
        const segs = smartChapterSegments$();
        const cThis = scoreToRgb(segment.score);
        const cLeft = index > 0 ? mixRgb(scoreToRgb(segs[index - 1].score), cThis) : cThis;
        const cRight = index < segs.length - 1 ? mixRgb(cThis, scoreToRgb(segs[index + 1].score)) : cThis;
        return {
            left: `${left}%`,
            width: `${Math.max(width, 0.18)}%`,
            background: `linear-gradient(to right, ${rgbString(cLeft)} 0%, ${rgbString(cThis)} 50%, ${rgbString(cRight)} 100%)`
        };
    };
    const promotionSegmentStyle = (segment: IVideoHighlightPromotionSegment) => {
        const durationSeconds = durationSeconds$();
        if (durationSeconds <= 0)
            return {};

        const left = (segment.start / durationSeconds) * 100;
        const width = ((segment.end - segment.start) / durationSeconds) * 100;
        return {
            left: `${left}%`,
            width: `${Math.max(width, 0.18)}%`
        };
    };
    const smartChapterTooltipSegment$ = createMemo(() => {
        const index = progressBarSmartChapterHovering$();
        return index >= 0 ? smartChapterSegments$()[index] : undefined;
    });
    const smartChapterTooltipStyle = () => {
        const progressBarWidth = progressBarDimensions().width;
        if (progressBarWidth <= 0)
            return {};

        const tooltipWidth = Math.min(SMART_CHAPTER_TOOLTIP_WIDTH, progressBarWidth);
        const halfTooltipWidth = tooltipWidth / 2;
        const pointerLeft = (smartChapterHoverPercent$() / 100) * progressBarWidth;
        const left = Math.max(halfTooltipWidth, Math.min(progressBarWidth - halfTooltipWidth, pointerLeft));

        return {
            left: `${left}px`,
            width: `${tooltipWidth}px`
        };
    };
    const smartChapterTooltipSummary = (segment: IVideoHighlightSegment) => {
        const summary = segment.summary?.trim();
        if (!summary)
            return undefined;

        return summary.length > 160 ? `${summary.slice(0, 157).trim()}...` : summary;
    };
    const smartChapterFilter$ = createMemo(() => props.smartChapterFilter ?? "smart");
    const smartChapterIndexStatus$ = createMemo(() => props.smartChapterIndexStatus);
    const hasSmartChapterSegments$ = createMemo(() => smartChapterSegments$().length > 0);
    const smartChapterIsPending$ = createMemo(() => {
        const status = smartChapterIndexStatus$();
        return status === "queued" || status === "running";
    });
    const smartChapterHasFailed$ = createMemo(() => smartChapterIndexStatus$() === "error");
    const showPendingSmartChapterStatus$ = createMemo(() => !hasSmartChapterSegments$() && smartChapterIsPending$());
    const showFailedSmartChapterStatus$ = createMemo(() => !hasSmartChapterSegments$() && smartChapterHasFailed$());
    const showSmartChapterControls$ = createMemo(() =>
        hasSmartChapterSegments$() || showPendingSmartChapterStatus$() || showFailedSmartChapterStatus$()
    );
    const smartChapterStatusLabel$ = createMemo(() => {
        if (showPendingSmartChapterStatus$() && smartChapterIndexStatus$() === "queued") return "Queued";
        if (showPendingSmartChapterStatus$() && smartChapterIndexStatus$() === "running") return "Analyzing";
        if (showFailedSmartChapterStatus$()) return "Failed";
        return smartChapterFilterOptions.find(option => option.id === smartChapterFilter$())?.label ?? "Smart";
    });
    const smartChapterControlTitle$ = createMemo(() => {
        if (showPendingSmartChapterStatus$() && smartChapterIndexStatus$() === "queued") return "Smart Chapters queued";
        if (showPendingSmartChapterStatus$() && smartChapterIndexStatus$() === "running") return "Smart Chapters analysis in progress";
        if (showFailedSmartChapterStatus$()) return `Smart Chapters analysis failed: ${props.smartChapterIndexError ?? "unknown error"}`;
        return "Smart Chapter filter";
    });
    const smartChapterFilterLabel$ = createMemo(() => {
        return smartChapterFilterOptions.find(option => option.id === smartChapterFilter$())?.label ?? "Smart";
    });
    // Score de chaque filtre = son SEUIL réel sur l'échelle, pour que la couleur
    // du losange/barre soit exactement celle où le filtre commence sur la seekbar.
    const filterLevelScore = (filter: SmartChapterFilter) => {
        if (filter === "top" || filter.startsWith("thesis:")) return 0.95; // >= 0.93
        if (filter === "strong") return 0.88;                              // seuil Strong
        if (filter === "good") return 0.72;                                // seuil Good (jaune)
        if (filter === "smart") return 0.55;                               // seuil Smart
        return 0.18; // video / all : froid (filler)
    };

    // Losange du bouton principal : UNE couleur pleine = la teinte du niveau actif
    // (celle de sa barre dans le menu), pas un dégradé.
    const filterSwatchBackground = (filter: SmartChapterFilter) => scoreToColor(filterLevelScore(filter));

    // Barre verticale d'une ligne du menu : elle échantillonne le VRAI gradient de
    // l'échelle entre les seuils voisins (pas un simple mix RGB), pour que les
    // barres empilées forment une colonne thermomètre fidèle et continue.
    const filterBarBackground = (index: number) => {
        const opts = smartChapterFilterOptions;
        const lv = (i: number) => filterLevelScore(opts[i].id);
        const scoreTop = index > 0 ? (lv(index - 1) + lv(index)) / 2 : lv(index);
        const scoreBot = index < opts.length - 1 ? (lv(index) + lv(index + 1)) / 2 : lv(index);
        const N = 6;
        const stops: string[] = [];
        for (let k = 0; k <= N; k++) {
            const sc = scoreTop + (scoreBot - scoreTop) * (k / N);
            stops.push(`${scoreToColor(sc)} ${Math.round((k / N) * 100)}%`);
        }
        return `linear-gradient(to bottom, ${stops.join(", ")})`;
    };

    const volumeWidth = createMemo(() => (props.volume ?? 0) * 72);

    const skip = (direction: number, skipAmountMs: number) => {
        let position = props.position.as("milliseconds");
        const duration = props.duration.as("milliseconds");
        if (duration > 0) {
            position = Math.max(Math.min(duration, position + direction * skipAmountMs), 0);
        } else {
            position = Math.max(position + direction * skipAmountMs, 0);
        }
        props.onSetPosition?.(Duration.fromMillis(position));
    };

    const handleKeyDown = (ev: KeyboardEvent) => {
        const target = ev.target as any;
        if (target) {
            const isInputField = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT';
            if (isInputField) {
                return;
            }
        }

        if (ev.ctrlKey) {
            switch (ev.key) {
                case "ArrowLeft":
                    props.onPreviousChapter?.();
                    props.onInteraction?.();
                    ev.preventDefault();
                    return;
                case "ArrowRight":
                    props.onNextChapter?.();
                    props.onInteraction?.();
                    ev.preventDefault();
                    return;
            }
        }
        
        if (ev.shiftKey) {
            switch (ev.key.toLowerCase()) {
                case "n":
                    props.onNextVideo?.();
                    props.onInteraction?.();
                    ev.preventDefault();
                    return;
                case "p":
                    props.onPreviousVideo?.();
                    props.onInteraction?.();
                    ev.preventDefault();
                    return;
            }
        }

        switch (ev.key) {
            case " ":
            case "k":
                if (props.isPlaying) {
                    onPause(ev as any);
                } else {
                    onPlay(ev as any);
                }
                props.onInteraction?.();
                ev.preventDefault();
                return;
            case "ArrowRight":
                startSkipping(1, 5000);
                props.onInteraction?.();
                ev.preventDefault();
                return;
            case "ArrowLeft":
                startSkipping(-1, 5000);
                props.onInteraction?.();
                ev.preventDefault();
                return;
            case "l":
                startSkipping(1, 10000);
                props.onInteraction?.();
                ev.preventDefault();
                return;
            case "j":
                startSkipping(-1, 10000);
                props.onInteraction?.();
                ev.preventDefault();
                return;
            case "ArrowUp":
                props.onSetVolume?.(Math.min((props.volume ?? 0) + 0.1, 1));
                props.onInteraction?.();
                ev.preventDefault();
                return;
            case "ArrowDown":
                props.onSetVolume?.(Math.max((props.volume ?? 0) - 0.1, 0));
                props.onInteraction?.();
                ev.preventDefault();
                return;
            case "f":
                onFullscreen(ev as any);
                props.onInteraction?.();
                ev.preventDefault();
                return;
            case "t":
                onTheatre(ev as any);
                props.onInteraction?.();
                ev.preventDefault();
                return;
            case "m":
                onToggleVolume(ev as any);
                props.onInteraction?.();
                ev.preventDefault();
                return;
            case "Home":
                props.onSetPosition?.(Duration.fromMillis(0));
                props.onInteraction?.();
                ev.preventDefault();
                return;
            case "End":
                props.onSetPosition?.(props.duration);
                props.onInteraction?.();
                ev.preventDefault();
                return;
            case "i":
                props.handleMinimize?.();
                props.onInteraction?.();
                ev.preventDefault();
                return;
            case "c":
                props.onToggleSubtitles?.();
                props.onInteraction?.();
                ev.preventDefault();
                return;
            case "/":
                props.onOpenSearch?.();
                props.onInteraction?.();
                ev.preventDefault();
                return;
            case "<":
                props.onDecreasePlaybackSpeed?.();
                props.onInteraction?.();
                ev.preventDefault();
                return;
            case ">":
                props.onIncreasePlaybackSpeed?.();
                props.onInteraction?.();
                ev.preventDefault();
                return;
            case ",":
                props.onSingleFrameBackward?.();
                props.onInteraction?.();
                ev.preventDefault();
                return;
            case ".":
                props.onSingleFrameForward?.();
                props.onInteraction?.();
                ev.preventDefault();
                return;
        }
    };

    const handleKeyUp = (ev: KeyboardEvent) => {
        switch (ev.key) {
            case "ArrowRight":
            case "ArrowLeft":
            case "j":
            case "l":
                stopSkipping();
                props.onInteraction?.();
                ev.preventDefault();
                return;
            case "Escape":
                props.handleEscape?.();
                props.onInteraction?.();
                ev.preventDefault();
                return;
        }
    };

    let startSkippingTimeout: NodeJS.Timeout | undefined;
    let skipInterval: NodeJS.Timeout | undefined;
    const startSkipping = (direction: number, skipAmountMs: number) => {
        stopSkipping();

        skip(direction, skipAmountMs);
        startSkippingTimeout = setTimeout(() => {
            skipInterval = setInterval(() => {
                skip(direction, skipAmountMs);
            }, 100);
        }, 2000);
    };

    const stopSkipping = () => {
        if (startSkippingTimeout) {
            clearTimeout(startSkippingTimeout);
            startSkippingTimeout = undefined;
        }

        if (skipInterval) {
            clearInterval(skipInterval);
            skipInterval = undefined;
        }
    };

    let progressBarContainer!: HTMLDivElement;

    function calculateTranslateX(chapter) {
        const left = (Math.max(1, chapter.timeStart) / (props.duration.milliseconds / 1000)) * progressBarContainer.offsetWidth + 2;
        let width = (((Math.min((props.duration.milliseconds / 1000), chapter.timeEnd - chapter.timeStart)) / (props.duration.milliseconds / 1000))) * progressBarContainer.offsetWidth + 2;
        if(width > progressBarContainer.offsetWidth - 4)
            width = progressBarContainer.offsetWidth - left;
        const labelWidth = (11 * (chapter.name.length) / 2);   
        const leftLabelCenter = left + (width / 2);
        if((leftLabelCenter - labelWidth/2) > 0) {
            const overflowWidth = Math.max(0, (leftLabelCenter + labelWidth/2) - (progressBarContainer.offsetWidth));
            if(overflowWidth > 0) {
                let percentage = overflowWidth / labelWidth;
                return -50 - Math.round(percentage * 100) - 1;
            }
        }
        else {
            const overflowWidth = (leftLabelCenter - labelWidth/2);
            if(overflowWidth < 0) {
                let percentage = (overflowWidth) / labelWidth * -1;
                return -50 + Math.floor(percentage * 100) + 1;
            }
        }
        return -50;
    }

    return (
        <div ref={containerRef}
            classList={{ [styles.container]: true, [styles.barOnly]: props.barOnly }}
            style={props.barOnly ? { "--seekbar-offset": `${props.barOnlyOffset ?? 0}px`, "--seekbar-opacity": String(props.barOnlyOpacity ?? 1) } : undefined}>
            <Show when={isSkippable$()}>
                <div class={styles.skipButton} onClick={props.onSkip}>
                    Skip
                </div>
            </Show>
            <div class={styles.pauseArea} onClick={onPause}>

            </div>
            <div ref={progressBar} class={styles.progressBar} />
            <div class={styles.progressBarBuffer} style={{ width: `${bufferWidth()}px` }} />
            <div class={styles.progressBarProgress} style={{ width: `${progressWidth()}px` }} />
            <div class={styles.progressBarContainer} ref={progressBarContainer}>
                <Show when={smartChapterSegments$().length > 0}>
                    <div class={styles.progressBarSmartChapters}>
                        <Index each={smartChapterSegments$()}>{(segment$, i: number) =>
                            <div
                                classList={{
                                    [styles.progressBarSmartChapter]: true,
                                    [styles.active]: props.activeSmartChapterIndex === i
                                }}
                                style={smartChapterStyle(segment$(), i)}
                            />
                        }</Index>
                    </div>
                    <Show when={smartChapterTooltipSegment$()}>
                        {(segment) => (
                            <div class={styles.smartChapterTooltip} style={smartChapterTooltipStyle()}>
                                <div class={styles.smartChapterTooltipTitle}>{segment().title}</div>
                                <Show when={smartChapterTooltipSummary(segment())}>
                                    {(summary) => <div class={styles.smartChapterTooltipSummary}>{summary()}</div>}
                                </Show>
                                <Show when={segment().thesisId != null}>
                                    <div class={styles.smartChapterTooltipThesis}>Thesis {segment().thesisId}</div>
                                </Show>
                            </div>
                        )}
                    </Show>
                </Show>
                <Show when={promotionSegments$().length > 0}>
                    <div class={styles.progressBarPromotions}>
                        <Index each={promotionSegments$()}>{(segment$) =>
                            <div
                                class={styles.progressBarPromotion}
                                title={`${segment$().category}: ${formatDuration(Duration.fromMillis(segment$().start * 1000))} - ${formatDuration(Duration.fromMillis(segment$().end * 1000))}`}
                                style={promotionSegmentStyle(segment$())}
                            />
                        }</Index>
                    </div>
                </Show>
                <Show when={(props.chapters?.length ?? 0) > 0}>
                    <div class={styles.progressBarChapters}>
                        <Index each={props.chapters}>{ (chapter$, i: number) =>
                            <div
                                classList={{
                                    [styles.progressBarChapter]: true, 
                                    [styles.hover]: progressBarChapterHovering$() == i,
                                    
                                }} 
                                style={{
                                    left: `calc(${(Math.max(1, chapter$().timeStart) / (props.duration.milliseconds / 1000)) * 100}% + 2px)`,
                                    width: `calc(${((Math.min((props.duration.milliseconds / 1000), chapter$().timeEnd - chapter$().timeStart)) / (props.duration.milliseconds / 1000)) * 100}% - 2px)`,
                                }}>
                                    <div class={styles.label} style={{
                                        transform: "translateX(" + calculateTranslateX(chapter$()) + "%)"
                                    }}>
                                        {chapter$().name}
                                    </div>
                                    <Show when={progressBarChapterHovering$() == i}>
                                        <div class={styles.hoverBar} 
                                            style={{
                                                width: (chapter$() == currentChapter$()) ? `calc(${currentChapterProgress$() * 100}%)` : ``
                                            }}
                                            classList={{
                                                [styles.pastProgress]: (chapter$().timeStart < (props.position.milliseconds / 1000)),
                                                [styles.partial]: chapter$() == currentChapter$()
                                            }}>
                                        </div>
                                        <Show when={(chapter$() == currentChapter$())}>
                                            <div class={styles.hoverBarPartial} style={{
                                                left: (chapter$() == currentChapter$()) ? `calc(${(currentChapterProgress$()) * 100}%)` : ``,
                                                width: (chapter$() == currentChapter$()) ? `calc(${(1 - currentChapterProgress$()) * 100}%)` : ``
                                            }}>

                                            </div>
                                        </Show>
                                    </Show>
                            </div>
                        }</Index>
                    </div>
                </Show>
            </div>
            <div class={styles.progressBarHandle} style={{ left: `${progressHandleLeft()}px` }} />
            <Show when={props.video} keyed>{video =>
                <SeekThumbnailView url={video.url} positionMs={seekHover()?.positionMs} left={seekHover()?.left ?? 0} />
            }</Show>
            <div class={styles.progressBarInteractiveArea} onMouseDown={startScrubbing} onMouseOut={onMouseOut} onMouseUp={stopScrubbing} onMouseMove={onMouseMove} />

            <div class={styles.leftButtonContainer} style={props.leftButtonContainerStyle}>
                <img src={play} class={styles.play} alt="play" style={{display: !props.isPlaying ? "block" : "none" }} onClick={(ev)=>onPlay(ev)} onDblClick={(e) => e.stopPropagation()} />
                <img src={pause} class={styles.pause} alt="pause" style={{display: props.isPlaying ? "block" : "none" }} onClick={(ev)=>onPause(ev)} onDblClick={(e) => e.stopPropagation()} />
                <Show when={props.onNextVideo && props.hasNextVideo}>
                    <img src={iconNext} class={styles.next} alt="next" onClick={(ev)=>onNext(ev)} onDblClick={(e) => e.stopPropagation()} />
                </Show>
                <Show when={showSmartChapterControls$()}>
                    <div class={styles.smartChapterNav} ref={smartChapterNavRef} onDblClick={(e) => e.stopPropagation()}>
                        <Show when={hasSmartChapterSegments$()}>
                            <button
                                class={styles.smartChapterNavButton}
                                disabled={!props.hasPreviousSmartChapter}
                                title="Previous Smart Chapter"
                                onClick={onPreviousSmartChapter}
                            >
                                <img src={iconSmartPrevious} alt="Previous Smart Chapter" />
                            </button>
                        </Show>
                        <button
                            classList={{
                                [styles.smartChapterFilterButton]: true,
                                [styles.smartChapterFilterPending]: showPendingSmartChapterStatus$(),
                                [styles.smartChapterFilterFailed]: showFailedSmartChapterStatus$()
                            }}
                            disabled={showPendingSmartChapterStatus$() || showFailedSmartChapterStatus$()}
                            title={smartChapterControlTitle$()}
                            onClick={onSmartChapterFilterMenu}
                        >
                            <span
                                classList={{
                                    [styles.smartChapterFilterMark]: true,
                                    [styles.smartChapterFilterMarkPending]: showPendingSmartChapterStatus$(),
                                    [styles.smartChapterFilterMarkFailed]: showFailedSmartChapterStatus$()
                                }}
                                style={{ background: showFailedSmartChapterStatus$() ? "#e45b5b" : showPendingSmartChapterStatus$() ? "#f4b83f" : filterSwatchBackground(smartChapterFilter$()) }}
                            />
                            <span class={styles.smartChapterFilterLabel}>{smartChapterStatusLabel$()}</span>
                        </button>
                        <Show when={hasSmartChapterSegments$()}>
                            <button
                                class={styles.smartChapterNavButton}
                                disabled={!props.hasNextSmartChapter}
                                title="Next Smart Chapter"
                                onClick={onNextSmartChapter}
                            >
                                <img src={iconSmartNext} alt="Next Smart Chapter" />
                            </button>
                        </Show>
                        <Show when={hasSmartChapterSegments$() && smartChapterFilterMenuOpen$()}>
                            <div class={styles.smartChapterFilterMenu}>
                                <For each={smartChapterFilterOptions}>{(option, i) =>
                                    <button
                                        classList={{
                                            [styles.smartChapterFilterMenuItem]: true,
                                            [styles.active]: smartChapterFilter$() === option.id
                                        }}
                                        onClick={(e) => onSetSmartChapterFilter(option.id, e)}
                                    >
                                        <span
                                            class={styles.smartChapterFilterSwatch}
                                            style={{ background: filterBarBackground(i()) }}
                                        />
                                        <span>
                                            <strong>{option.label}</strong>
                                            <small>{option.description}</small>
                                        </span>
                                    </button>
                                }</For>
                            </div>
                        </Show>
                    </div>
                </Show>
                <img src={props.volume ? ic_volume : ic_mute} class={styles.volume} alt="volume" onClick={(ev)=> onToggleVolume(ev)} onDblClick={(e) => e.stopPropagation()} />
                <Show when={props.volume !== undefined}>
                    <div style="position: relative; height: 24px; width: 92px; flex-shrink: 0" onDblClick={(e) => e.stopPropagation()}>
                        <div ref={volumeBar} class={styles.volumeBar} />
                        <div class={styles.volumeBarProgress} style={{ width: `${volumeWidth()}px` }} />
                        <div class={styles.volumeBarHandle} style={{ left: `${volumeWidth()}px` }} />
                        <div class={styles.volumeBarInteractiveArea} onMouseDown={startChangingVolume} onMouseOut={stopChangingVolume} onMouseUp={stopChangingVolume} onMouseMove={onMouseMove} />
                    </div>
                </Show>

                <div class={styles.positionContainer}>
                    <div class={styles.position}>{formatDuration(props.position)}</div>
                    <Show when={props.video?.isLive && dateFromAny(props.video?.dateTime, DateTime.min())! <= DateTime.now()}>
                        <div class={styles.liveBadge}>LIVE</div>
                    </Show>
                    <Show when={props.video?.isLive && dateFromAny(props.video?.dateTime, DateTime.min())! > DateTime.now()}>
                        <div class={styles.plannedBadge}>PLANNED</div>
                    </Show>
                    <Show when={!props.video?.isLive}>
                        <div class={styles.duration}>/&nbsp&nbsp{formatDuration(props.duration)}</div>
                    </Show>
                    <Show when={currentChapter$()}>
                        <div class={styles.currentChapter}>
                            • {currentChapter$()?.name}
                        </div>
                    </Show>
                </div>
            </div>

            <div class={styles.buttonContainer} style={props.rightButtonContainerStyle}>
                <Show when={props.handleFullscreen}>
                    <img src={fullscreen} class={styles.fullscreen} alt="fullscreen" onClick={onFullscreen} onDblClick={(e) => e.stopPropagation()} />
                </Show>
                <Show when={props.handleTheatre}>
                    <img src={iconTheatre} class={styles.theatre} alt="theatre" onClick={onTheatre} onDblClick={(e) => e.stopPropagation()} />
                </Show>
                <Show when={props.onToggleXRay != null}>
                    <img
                        src={props.xRayOpen ? iconSidebarClose : iconSidebarOpen}
                        class={styles.xRayToggle}
                        classList={{ [styles.xRayToggleActive]: !!props.xRayOpen }}
                        alt="Smart Analysis"
                        title="Smart Analysis"
                        onClick={onToggleXRay}
                        onDblClick={(e) => e.stopPropagation()}
                    />
                </Show>
                <img src={cast} class={styles.cast} alt="cast" onClick={onCast} onDblClick={(e) => e.stopPropagation()} />
                <img ref={(el)=>settingsButton = el} src={settings} class={styles.settings} alt="settings" onClick={(ev)=>onSettings(ev)} onDblClick={(e) => e.stopPropagation()} />
                {props.buttons}
            </div>
            {props.children}
        </div>
    );
};

export default PlayerControlsView;
