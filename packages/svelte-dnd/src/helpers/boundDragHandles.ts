/**
 * The drag handles that are bound to a handle zone, with that zone. The pointer and keyboard actions leave presses on
 * controls inside an item alone, and use this to tell a handle that is a control itself, such as a button, from the
 * others. Only the handle's own zone makes the exception: a locked handle must not drag the item of a zone around it.
 */
export const boundDragHandles: WeakMap<EventTarget, HTMLElement> = new WeakMap<EventTarget, HTMLElement>();
