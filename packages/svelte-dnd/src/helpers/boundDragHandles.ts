/**
 * The drag handles that are bound to a handle zone. The pointer and keyboard actions leave presses on controls inside an
 * item alone, and use this to tell a handle that is a control itself, such as a button, from the others.
 */
export const boundDragHandles: WeakSet<EventTarget> = new WeakSet<EventTarget>();
