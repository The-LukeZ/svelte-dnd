import {
    findCenter,
    getAbsoluteRectNoTransforms,
    getBoundingRectNoTransforms,
    isPointInsideRect,
    type Point,
    type Rect,
} from "./intersection";
import { SHADOW_ELEMENT_ATTRIBUTE_NAME } from "../constants";
import { getWindowOf } from "./util";

export type Index = {
    /** the would be index */
    index: number;
    /** false if the element is actually over an item, true if it is not over any but this index is the closest */
    isProximityBased: boolean;
};

type Axis = "x" | "y";
/** A child of the zone. Only items are compared with the point, the shadow element and the phantom just take up space. */
type Slot = { rect: Rect; center: Point; isItem: boolean };
/** How far the window is scrolled */
type Scroll = { scrollX: number; scrollY: number };
/** Slots that follow each other along the main axis: a row, or a column */
type Line = { slots: Slot[]; start: number; end: number };

/**
 * The absolute rect without transforms. It is not clipped by scroll containers, so the middle of an item that is partly
 * scrolled out of view is the middle of the whole item.
 */
function getSlot(el: HTMLElement, isItem: boolean, { scrollX, scrollY }: Scroll): Slot {
    const { top, bottom, left, right } = getBoundingRectNoTransforms(el, false);
    const rect = { top: top + scrollY, bottom: bottom + scrollY, left: left + scrollX, right: right + scrollX };
    return { rect, center: findCenter(rect), isItem };
}

const startOf = (rect: Rect, axis: Axis): number => (axis === "x" ? rect.left : rect.top);
const endOf = (rect: Rect, axis: Axis): number => (axis === "x" ? rect.right : rect.bottom);

/** Whether the middle of one range is inside the other, which tolerates items that overlap a little */
function areAligned(startA: number, endA: number, startB: number, endB: number): boolean {
    const middleA = (startA + endA) / 2;
    const middleB = (startB + endB) / 2;
    return (middleA >= startB && middleA < endB) || (middleB >= startA && middleB < endA);
}

function areSideBySide({ rect: a, center: centerA }: Slot, { rect: b, center: centerB }: Slot): boolean {
    if (!areAligned(a.top, a.bottom, b.top, b.bottom)) return false;
    return (
        !areAligned(a.left, a.right, b.left, b.right) ||
        Math.abs(centerA.x - centerB.x) > Math.abs(centerA.y - centerB.y)
    );
}

/**
 * Works out from the positions how the children flow, so it covers flex, grid, floats and inline items alike.
 * @returns the axis the items follow each other on, and 1 when they go right or down, -1 when they go left or up
 */
function findFlow(slots: Slot[]): { axis: Axis; direction: 1 | -1 } {
    for (let i = 1; i < slots.length; i++) {
        if (areSideBySide(slots[i - 1], slots[i])) {
            return { axis: "x", direction: slots[i].center.x < slots[i - 1].center.x ? -1 : 1 };
        }
    }
    return { axis: "y", direction: slots.length > 1 && slots[1].center.y < slots[0].center.y ? -1 : 1 };
}

/** Whether the slot follows the previous one in its row. In a grid, a row can hold an item that spans several rows. */
function continuesRow(line: Line, previous: Slot, slot: Slot, direction: 1 | -1): boolean {
    const distanceX = (slot.center.x - previous.center.x) * direction;
    if (distanceX <= 0) return false;
    if (!areAligned(line.start, line.end, slot.rect.top, slot.rect.bottom)) return false;
    // beside an item that spans several rows, an item can also be below the previous one
    return (
        !areAligned(previous.rect.left, previous.rect.right, slot.rect.left, slot.rect.right) ||
        distanceX > Math.abs(slot.center.y - previous.center.y)
    );
}

/** Splits the slots into the rows, or the columns, they wrap into. A list that does not wrap is one line. */
function splitIntoLines(slots: Slot[], axis: Axis, direction: 1 | -1): Line[] {
    const crossAxis = axis === "x" ? "y" : "x";
    const lines: Line[] = [];
    slots.forEach((slot, i) => {
        const line = lines[lines.length - 1];
        const start = startOf(slot.rect, crossAxis);
        const end = endOf(slot.rect, crossAxis);
        // Items of one column can be aligned to different sides, so a new column shows by going back to its beginning
        const continuesLine =
            line &&
            (axis === "x"
                ? continuesRow(line, slots[i - 1], slot, direction)
                : (slot.center.y - slots[i - 1].center.y) * direction >= 0);
        if (continuesLine) {
            line.slots.push(slot);
            line.start = Math.min(line.start, start);
            line.end = Math.max(line.end, end);
        } else {
            lines.push({ slots: [slot], start, end });
        }
    });
    return lines;
}

function getDistance({ x, y }: Point, { left, right, top, bottom }: Rect): number {
    return Math.hypot(Math.max(left - x, x - right, 0), Math.max(top - y, y - bottom, 0));
}

/**
 * Finds the row, or the column, the point is in, or else the closest one. Items that span several rows make the rows
 * overlap. The closest item decides then, which is the one under the point if there is one.
 */
function findClosestLine(referencePoint: Point, lines: Line[], axis: Axis): number {
    const crossPosition = axis === "x" ? referencePoint.y : referencePoint.x;
    const lineDistances = lines.map(({ start, end }) => Math.max(start - crossPosition, crossPosition - end, 0));
    const minLineDistance = Math.min(...lineDistances);
    let closest = 0;
    let minDistance = Infinity;
    lines.forEach(({ slots }, i) => {
        if (lineDistances[i] !== minLineDistance) return;
        for (const { rect } of slots) {
            const distance = getDistance(referencePoint, rect);
            if (distance < minDistance) {
                minDistance = distance;
                closest = i;
            }
        }
    });
    return closest;
}

/**
 * Measures the slot an additional item would take at the end. In a wrapping layout that can be a new row, which no child
 * shows. It is an invisible clone of the last rendered child that is removed at once (same task, so no paint).
 */
function measurePhantomSlot(collectionBelowEl: HTMLElement, lastRendered: HTMLElement, scroll: Scroll): Slot {
    // a shallow clone is enough for the size
    const phantom = lastRendered.cloneNode(false) as HTMLElement;
    phantom.style.visibility = "hidden";
    phantom.style.pointerEvents = "none";
    collectionBelowEl.appendChild(phantom);
    const slot = getSlot(phantom, false, scroll);
    collectionBelowEl.removeChild(phantom);
    return slot;
}

/**
 * Find the index for the dragged element in the list it is dragged over: how many items it comes after. It comes after
 * an item once the reference point is past the item's middle. When the items wrap, the closest row is found first and
 * the middles are compared within it. Children that are not rendered (display: none) have no position to compare, but
 * count in the index, because it is an index into the zone's items.
 * @param referencePoint - The reference point for detection (cursor position or element center)
 * @returns if the element is over the container the Index object otherwise null
 */
export function findWouldBeIndex(referencePoint: Point, collectionBelowEl: HTMLElement): Index | null {
    const collectionRect = getAbsoluteRectNoTransforms(collectionBelowEl);
    if (!isPointInsideRect(referencePoint, collectionRect)) {
        return null;
    }

    // the dz children are HTMLElements
    const children = Array.from(collectionBelowEl.children) as HTMLElement[];
    // the container is empty, floating element should be the first
    if (children.length === 0) {
        return { index: 0, isProximityBased: true };
    }
    const { scrollX, scrollY } = getWindowOf(collectionBelowEl);
    const scroll = { scrollX, scrollY };
    const slots: Slot[] = [];
    let lastRendered: HTMLElement | undefined;
    // the index of each rendered item among all the items, rendered or not
    const itemIndexes: number[] = [];
    let itemCount = 0;
    let shadowIndex: number | undefined;
    for (const child of children) {
        const isItem = !child.getAttribute(SHADOW_ELEMENT_ATTRIBUTE_NAME);
        const slot = getSlot(child, isItem, scroll);
        const { left, right, top, bottom } = slot.rect;
        // an element without a size can still be rendered, so only those are asked for their boxes
        const isRendered = left !== right || top !== bottom || child.getClientRects().length > 0;
        if (isRendered) {
            slots.push(slot);
            lastRendered = child;
        }
        if (!isItem) {
            shadowIndex = itemCount;
        } else {
            if (isRendered) itemIndexes.push(itemCount);
            itemCount++;
        }
    }
    if (!lastRendered) {
        return { index: itemCount, isProximityBased: true };
    }

    const isProximityBased = !slots.some(({ rect }) => isPointInsideRect(referencePoint, rect));
    // The shadow element already takes up the additional slot. Without it, the slot matters when the point is over no
    // item, and it shows which way a single item flows.
    if (slots.every(({ isItem }) => isItem) && (isProximityBased || slots.length === 1)) {
        slots.push(measurePhantomSlot(collectionBelowEl, lastRendered, scroll));
    }

    const { axis, direction } = findFlow(slots);
    const lines = splitIntoLines(slots, axis, direction);
    const closestLine = findClosestLine(referencePoint, lines, axis);

    let renderedBefore = 0;
    lines.slice(0, closestLine + 1).forEach((line, i) => {
        for (const { center, isItem } of line.slots) {
            if (isItem && (i < closestLine || (referencePoint[axis] - center[axis]) * direction > 0)) renderedBefore++;
        }
    });
    // Next to items that are not rendered, several indexes look the same. The shadow element keeps its own if it is one
    // of them, so that dropping an item where it was does not move it past a hidden one.
    const lowest = renderedBefore === 0 ? 0 : itemIndexes[renderedBefore - 1] + 1;
    const highest = itemIndexes[renderedBefore] ?? itemCount;
    const index = Math.max(lowest, Math.min(shadowIndex ?? highest, highest));
    return { index, isProximityBased };
}
