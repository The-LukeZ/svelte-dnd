import { findWouldBeIndex } from "./listUtil";
import { isElementOffDocument, type Point } from "./intersection";
import type { MultiScroller } from "./multiScroller";
import {
    dispatchDraggedElementEnteredContainer,
    dispatchDraggedElementLeftContainerForAnother,
    dispatchDraggedElementLeftContainerForNone,
    dispatchDraggedLeftDocument,
    dispatchDraggedElementIsOverIndex,
} from "./dispatcher";
import { clearTimeoutIn, getDepth, getWindowOf, setTimeoutIn } from "./util";
import { printDebug } from "../constants";

const INTERVAL_MS = 200;
let next: ReturnType<typeof setTimeoutIn> | undefined;
// The observation in progress. A consider handler can end the drag in the middle of an observation tick, for example by
// removing the drag's window, and the tick must not carry on with a drag that has ended.
let currentObservation: object | undefined;
// Adds a zone to the observation in progress, for a zone created mid-drag
let addToCurrentObservation: ((dz: HTMLElement, intervalMs: number) => void) | undefined;
// Tells the observation in progress that something other than its multiScroller scrolled, such as the wheel
let markCurrentObservationScrolled: (() => void) | undefined;

function isSamePoint(a: Point, b: Point | undefined): boolean {
    return !!b && a.x === b.x && a.y === b.y;
}

/**
 * Tracks the dragged elements and performs the side effects when it is dragged over a drop zone (basically dispatching custom-events scrolling)
 * @param getReferencePoint - Function that returns the reference point for detection (cursor or element center)
 * @param getPointerPosition - the pointer in document coordinates. While it stays still, only the index within the
 * current zone can change.
 * @param canDropInto - whether a zone accepts the dragged element now. It is asked on every tick, because the answer can
 * change mid-drag. A zone that does not is passed over, so a zone around it can take the element.
 */
export function observe(
    draggedEl: HTMLElement,
    dropZones: Set<HTMLElement>,
    intervalMs: number | undefined = INTERVAL_MS,
    multiScroller: MultiScroller,
    getReferencePoint: () => Point,
    getPointerPosition: () => Point,
    canDropInto: (dz: HTMLElement) => boolean,
): void {
    // initialization
    let lastDropZoneFound: HTMLElement | undefined;
    let lastIndexFound: number | undefined;
    let lastIsDraggedInADropZone = false;
    let lastReferencePoint: Point | undefined;
    let lastPointerPosition: Point | undefined;
    // the indexes the dragged element had in its zone since the pointer last moved
    const indexesUnderStillPointer = new Set<number>();
    let isScrolledElsewhere = false;
    let lastCandidates: HTMLElement[] = [];
    const win = getWindowOf(draggedEl);
    const observation = {};
    currentObservation = observation;
    // We are sorting to make sure that in case of nested zones of the same type the one "on top" is considered first
    const dropZonesFromDeepToShallow = Array.from(dropZones).sort((dz1, dz2) => getDepth(dz2) - getDepth(dz1));
    addToCurrentObservation = (dz, newIntervalMs) => {
        if (dropZonesFromDeepToShallow.includes(dz)) return;
        // the ticks from the next one on use it
        intervalMs = newIntervalMs;
        dropZonesFromDeepToShallow.push(dz);
        dropZonesFromDeepToShallow.sort((dz1, dz2) => getDepth(dz2) - getDepth(dz1));
        // the next tick decides again even if the dragged element has not moved: the zone may be under it already
        lastPointerPosition = undefined;
    };
    markCurrentObservationScrolled = () => {
        isScrolledElsewhere = true;
    };

    /**
     * Follows the dragged element's centre while the pointer stays still. The centre moves then because the element
     * morphs into the size of the zone it is in. The obvious way, a full decision, can put the centre back over the zone
     * the element came from, where it morphs back: the two zones then play ping-pong and nobody ever wins. So it stays in
     * its zone, and takes no index twice, because the size can depend on the index as well.
     */
    function followMorph(referencePoint: Point): void {
        if (!lastDropZoneFound) return;
        const indexObj = findWouldBeIndex(referencePoint, lastDropZoneFound);
        if (!indexObj || indexesUnderStillPointer.has(indexObj.index)) return;
        dispatchDraggedElementIsOverIndex(lastDropZoneFound, indexObj, draggedEl);
        lastIndexFound = indexObj.index;
        indexesUnderStillPointer.add(indexObj.index);
    }

    /**
     * The main function in this module. Tracks where everything is/ should be a take the actions
     */
    function andNow(): void {
        const referencePoint = getReferencePoint();
        const pointerPosition = getPointerPosition();
        // a scroll moves the items under a pointer that stays still, so it is decided like an auto scroll
        const scrolled = multiScroller.multiScrollIfNeeded() || isScrolledElsewhere;
        isScrolledElsewhere = false;
        const candidates = dropZonesFromDeepToShallow.filter(canDropInto);
        const candidatesChanged =
            candidates.length !== lastCandidates.length || candidates.some((dz, i) => dz !== lastCandidates[i]);
        lastCandidates = candidates;
        // nothing to decide again while the element stays where it is. A small move counts: it can cross an item's middle.
        if (!scrolled && !candidatesChanged && isSamePoint(pointerPosition, lastPointerPosition)) {
            if (!isSamePoint(referencePoint, lastReferencePoint)) {
                lastReferencePoint = referencePoint;
                followMorph(referencePoint);
                if (currentObservation !== observation) return;
            }
            next = setTimeoutIn(win, andNow, intervalMs);
            return;
        }
        if (isElementOffDocument(draggedEl)) {
            printDebug(() => "off document");
            dispatchDraggedLeftDocument(draggedEl);
            return;
        }

        lastReferencePoint = referencePoint;
        lastPointerPosition = pointerPosition;
        // this is a simple algorithm, potential improvement: first look at lastDropZoneFound
        let isDraggedInADropZone = false;
        for (const dz of candidates) {
            const indexObj = findWouldBeIndex(referencePoint, dz);
            if (indexObj === null) {
                // it is not inside
                continue;
            }
            const { index } = indexObj;
            isDraggedInADropZone = true;
            // the element is over a container
            if (dz !== lastDropZoneFound) {
                lastDropZoneFound && dispatchDraggedElementLeftContainerForAnother(lastDropZoneFound, draggedEl, dz);
                if (currentObservation !== observation) return;
                dispatchDraggedElementEnteredContainer(dz, indexObj, draggedEl);
                lastDropZoneFound = dz;
                lastIndexFound = index;
            } else if (index !== lastIndexFound) {
                dispatchDraggedElementIsOverIndex(dz, indexObj, draggedEl);
                lastIndexFound = index;
            }
            // we handle looping with the 'continue' statement above
            break;
        }
        // the first time the dragged element is not in any dropzone we need to notify the last dropzone it was in
        if (!isDraggedInADropZone && lastIsDraggedInADropZone && lastDropZoneFound) {
            dispatchDraggedElementLeftContainerForNone(lastDropZoneFound, draggedEl);
            lastDropZoneFound = undefined;
            lastIndexFound = undefined;
            lastIsDraggedInADropZone = false;
        } else {
            lastIsDraggedInADropZone = true;
        }
        if (currentObservation !== observation) return;
        indexesUnderStillPointer.clear();
        if (lastIndexFound !== undefined) indexesUnderStillPointer.add(lastIndexFound);
        next = setTimeoutIn(win, andNow, intervalMs);
    }
    andNow();
}

// assumption - we can only observe one dragged element at a time, this could be changed in the future
export function unobserve(): void {
    printDebug(() => "unobserving");
    currentObservation = undefined;
    addToCurrentObservation = undefined;
    markCurrentObservationScrolled = undefined;
    clearTimeoutIn(next);
    next = undefined;
}

/**
 * Adds a drop zone to the observation in progress, keeping what the observation knows about where the dragged element
 * is. Does nothing when there is none.
 * @param intervalMs - the observation interval for the zones watched now, the new one included
 */
export function observeDropZone(dz: HTMLElement, intervalMs: number): void {
    addToCurrentObservation?.(dz, intervalMs);
}

/**
 * Tells the observation in progress that a container scrolled outside of its auto scrolling, such as by the wheel
 * (isaacHagoel/svelte-dnd-action#583 upstream). Its next tick decides again with fresh item positions, even if the
 * dragged element has not moved. Does nothing when there is none.
 */
export function observeScroll(): void {
    markCurrentObservationScrolled?.();
}
