import { Accessor, createSignal, Setter } from "solid-js";
import { Pager } from "./Pager";
import StateWebsocket from "../../../state/StateWebsocket";
import { updateDataArray } from "../../../utility";
import { ContentType } from "../ContentType";


export abstract class RefreshPager<T> extends Pager<T> {

    abstract uniqueId: string;
    
    hadInitialUpdate$: Accessor<boolean>;
    private setHadInitialUpdate: Setter<boolean>;
    private pendingUpdates = new Map<string, PagerResult<T>>();

    constructor() {
        super();
        const [initialUpdateSignal$, setInitialUpdateSignal] = createSignal(false);
        this.hadInitialUpdate$ = initialUpdateSignal$;
        this.setHadInitialUpdate = setInitialUpdateSignal;
    }

    private applyRefreshResult(result: PagerResult<T>) {
        this.hasMore = !!result.hasMore;
        this.error = result.exception;
        const results = result.results ?? [];
        const newDataFiltered = results.filter(this.filter ? this.filter : () => true);
        updateDataArray(this.data, results, (a, b) => this.modified(a, b), (a, b) => this.added(a, b), (a, b) => this.removed(a, b));
        updateDataArray(this.dataFiltered, newDataFiltered, (a, b) => this.modifiedFiltered(a, b), (a, b) => this.addedFiltered(a, b), (a, b) => this.removedFiltered(a, b));

        if (!this.hadInitialUpdate$())
            this.setHadInitialUpdate(true);
    }

    override beforeLoad() {
        this.pendingUpdates.clear();
        StateWebsocket?.registerHandlerNew("PagerUpdated", (packet) => {
            const result = packet.payload as PagerResult<T>;
            if (!this.id) {
                if (packet.id)
                    this.pendingUpdates.set(packet.id, result);
                return;
            }
            if (packet.id == this.id) {
                console.log("Pager updated");
                this.applyRefreshResult(result);
            }
        }, this.uniqueId);
    }

    override afterLoad() {
        const pending = this.id ? this.pendingUpdates.get(this.id) : undefined;
        this.pendingUpdates.clear();
        if (pending) {
            console.log("Applying buffered PagerUpdated result");
            this.applyRefreshResult(pending);
            return;
        }
        // If the backend already resolved the real feed before replying to the initial HTTP request,
        // no PagerUpdated WebSocket packet will arrive after this.id is assigned.
        const hasRealItems = this.data.some((item: any) => item?.contentType !== ContentType.PLACEHOLDER);
        if (hasRealItems && !this.hadInitialUpdate$())
            this.setHadInitialUpdate(true);
    }

    static async fromMethodsRefresh<T>(uid: string, loadMethod: ()=>Promise<PagerResult<T>>, nextMethod: ()=>Promise<PagerResult<T>>) {
        const pager = new class extends RefreshPager<T> {
            fetchLoad = loadMethod;
            fetchNextPage = nextMethod;
            uniqueId = uid;
        };
        await pager.load();
        return pager;
    }
}
