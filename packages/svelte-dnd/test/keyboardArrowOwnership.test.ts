import { SOURCES, TRIGGERS } from "../src/constants";
import type { DndEvent } from "../src/types";
import { setAriaStrings } from "../src/helpers/aria";
import { attachHandle, createHandleZone } from "../src/wrappers/withDragHandles";
import type { WindowWithGlobals } from "../src/helpers/util";
import { alertText, createFrame, createList, failOnListenerErrors, key, mouse } from "./helpers/otherWindow";

failOnListenerErrors();

describe("keyboard arrow ownership", () => {
    const cleanups: (() => void)[] = [];
    afterEach(() =>
        cleanups
            .splice(0)
            .reverse()
            .forEach((cleanup) => cleanup()),
    );
    afterEach(() => setAriaStrings(null));

    function list(doc: Document, options: Parameters<typeof createList>[1]): ReturnType<typeof createList> {
        const created = createList(doc, options);
        cleanups.push(() => {
            created.action.destroy();
            created.zone.remove();
        });
        return created;
    }
    function grab(created: ReturnType<typeof createList>, name: string): void {
        created.element(name).focus();
        key(created.element(name), "Enter");
    }
    function press(target: Element, arrow: string): KeyboardEvent {
        const event = new (target.ownerDocument.defaultView as WindowWithGlobals).KeyboardEvent("keydown", {
            key: arrow,
            bubbles: true,
            cancelable: true,
        });
        target.dispatchEvent(event);
        return event;
    }
    function expectUnclaimed(target: Element, arrow: string): void {
        let bubbledEvent: Event | undefined;
        const onKeyDown = (event: Event): void => {
            bubbledEvent = event;
        };
        const body = target.ownerDocument.body;
        body.addEventListener("keydown", onKeyDown);
        let event: KeyboardEvent;
        try {
            event = press(target, arrow);
        } finally {
            body.removeEventListener("keydown", onKeyDown);
        }
        expect(event.defaultPrevented, "the control keeps its default key behaviour").to.equal(false);
        expect(bubbledEvent, "the key can reach consumer handlers outside the item").to.equal(event);
    }

    ["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"].forEach((arrow) => {
        [
            { where: "same list" },
            { where: "other type" },
            { where: "incoming disabled" },
            { where: "other document" },
            { where: "same list", direct: true },
            { where: "other document", direct: true },
        ].forEach(({ where, direct = false }) => {
            it(`does not claim ${arrow} from ${direct ? "an ungrabbed item" : "a button in another item"} (${where})`, () => {
                const source = list(document, { label: "Source", names: ["a", "b", "c"], type: "cards" });
                let target = source;
                if (where !== "same list") {
                    let doc = document;
                    if (where === "other document") {
                        const frame = createFrame();
                        cleanups.push(() => frame.frame.remove());
                        doc = frame.doc;
                    }
                    target = list(doc, {
                        label: "Target",
                        names: ["x", "y", "z"],
                        type: where === "other type" ? "other" : "cards",
                        dropFromOthersDisabled: where === "incoming disabled",
                    });
                }
                grab(source, "b");
                const sourceNames = source.names();
                const targetNames = target.names();
                const announcement = alertText(document);
                const targetAnnouncement = alertText(target.doc);
                const sourceEvents = source.events.length;
                const targetEvents = target.events.length;
                const itemName = target === source ? (arrow === "ArrowUp" || arrow === "ArrowLeft" ? "c" : "a") : "y";
                const otherItem = target.element(itemName);
                const eventTarget = direct ? otherItem : target.doc.createElement("button");
                if (!direct) otherItem.appendChild(eventTarget);
                expect(eventTarget.tabIndex, "only native controls remain in the tab order during a grab").to.equal(
                    direct ? -1 : 0,
                );
                eventTarget.focus();
                expectUnclaimed(eventTarget, arrow);
                expect(source.names()).to.deep.equal(sourceNames);
                expect(target.names()).to.deep.equal(targetNames);
                expect(source.events).to.have.length(sourceEvents);
                expect(target.events).to.have.length(targetEvents);
                expect(alertText(document)).to.equal(announcement);
                expect(alertText(target.doc)).to.equal(targetAnnouncement);
            });
        });

        it(`still reorders the grabbed item with ${arrow} after transferring to another list`, () => {
            const source = list(document, { label: "Source", names: ["a", "b", "c"] });
            const target = list(document, { label: "Target", names: ["x", "y"] });
            grab(source, "b");
            target.zone.focus();
            const item = target.element("b");
            expect(document.activeElement).to.equal(item);
            // Put the transferred item in the middle so all four directions can move it.
            if (target.names()[0] === "b") press(item, "ArrowDown");
            else press(item, "ArrowUp");
            const event = press(item, arrow);
            expect(event.defaultPrevented).to.equal(true);
            expect(source.names()).to.deep.equal(["a", "c"]);
            expect(target.names()).to.deep.equal(
                arrow === "ArrowUp" || arrow === "ArrowLeft" ? ["b", "x", "y"] : ["x", "y", "b"],
            );
            const last = target.events[target.events.length - 1];
            expect(last.detail.info).to.deep.equal({
                trigger: TRIGGERS.DROPPED_INTO_ZONE,
                id: "b",
                source: SOURCES.KEYBOARD,
            });
        });

        it(`does not continue ${arrow} in the old list when an announcement moves the grab`, () => {
            const source = list(document, { label: "Source", names: ["a", "b", "c"] });
            const target = list(document, { label: "Target", names: ["x", "y"] });
            setAriaStrings({
                movedToPosition: () => {
                    target.zone.focus();
                    return "Moved";
                },
            });
            grab(source, "b");
            press(source.element("b"), arrow);
            expect(source.names()).to.deep.equal(["a", "c"]);
            expect(target.names()).to.include("b");
            expect(
                source.events.filter((event) => event.type === "finalize").map((event) => event.detail.info.trigger),
            ).to.deep.equal([TRIGGERS.DROPPED_INTO_ANOTHER]);
        });
    });

    ["button", "input", "select", "a", "contenteditable"].forEach((kind) => {
        it(`leaves arrow keys to a nested ${kind} inside the grabbed item`, () => {
            const source = list(document, { label: "Source", names: ["a", "b", "c"] });
            const control = document.createElement(kind === "contenteditable" ? "span" : kind);
            if (kind === "a") (control as HTMLAnchorElement).href = "#";
            if (kind === "contenteditable") control.contentEditable = "true";
            source.element("b").appendChild(control);
            grab(source, "b");
            const announcement = alertText(document);
            control.focus();
            expectUnclaimed(control, "ArrowDown");
            expectUnclaimed(control, "ArrowUp");
            expect(source.names()).to.deep.equal(["a", "b", "c"]);
            expect(source.events).to.have.length(1);
            expect(alertText(document)).to.equal(announcement);
        });
    });

    describe("a <button> drag handle", () => {
        function setup() {
            const zone = document.createElement("div");
            const item = document.createElement("div");
            const handle = document.createElement("button");
            const control = document.createElement("button");
            handle.style.padding = "10px";
            item.append(handle, control);
            zone.append(item);
            document.body.appendChild(zone);
            const triggers: string[] = [];
            const zoneAction = createHandleZone(zone, {
                items: [{ id: "a" }],
                dropAnimationDisabled: true,
                onconsider: (e) => triggers.push(e.info.trigger),
            });
            const detachHandle = attachHandle(handle);
            cleanups.push(() => {
                zoneAction.destroy();
                detachHandle();
                zone.remove();
            });
            return { handle, control, triggers };
        }

        [" ", "Enter"].forEach((k) => {
            it(`starts a drag with ${JSON.stringify(k)}`, () => {
                const { handle, triggers } = setup();
                handle.focus();
                expect(press(handle, k).defaultPrevented).to.equal(true);
                expect(triggers).to.deep.equal([TRIGGERS.DRAG_STARTED]);
                key(window, "Escape");
            });
        });

        it("starts a drag when the pointer is pressed on its padding", () => {
            const { handle, triggers } = setup();
            const { left, top } = handle.getBoundingClientRect();
            handle.dispatchEvent(mouse(window, "mousedown", left + 2, top + 2));
            window.dispatchEvent(mouse(window, "mousemove", left + 2, top + 12));
            window.dispatchEvent(mouse(window, "mouseup", left + 2, top + 12));
            expect(triggers).to.include(TRIGGERS.DRAG_STARTED);
        });

        it("leaves another button in the item alone", () => {
            const { handle, control, triggers } = setup();
            expect(press(control, " ").defaultPrevented).to.equal(false);
            expect(triggers).to.deep.equal([]);
            // during a drag the items listen to keys
            press(handle, " ");
            expect(press(control, " ").defaultPrevented, "mid-drag").to.equal(false);
            expect(triggers).to.deep.equal([TRIGGERS.DRAG_STARTED]);
            key(window, "Escape");
        });
    });

    ([{ dragDisabled: true }, { keyboardDragDisabled: true }] as const).forEach((lock) => {
        it(`does not drag the outer item from a <button> handle of a nested zone with ${JSON.stringify(lock)}`, () => {
            const outer = list(document, { label: "Outer", names: ["o"], dropAnimationDisabled: true });
            const inner = document.createElement("div");
            const item = document.createElement("div");
            const handle = document.createElement("button");
            handle.style.padding = "10px";
            item.appendChild(handle);
            inner.appendChild(item);
            outer.element("o").appendChild(inner);
            const innerAction = createHandleZone(inner, { items: [{ id: "i" }], type: "inner", ...lock });
            const detachHandle = attachHandle(handle);
            cleanups.push(() => {
                innerAction.destroy();
                detachHandle();
            });
            expect(press(handle, "Enter").defaultPrevented).to.equal(false);
            expect(outer.events).to.deep.equal([]);
            if ("dragDisabled" in lock) {
                const { left, top } = handle.getBoundingClientRect();
                handle.dispatchEvent(mouse(window, "mousedown", left + 2, top + 2));
                window.dispatchEvent(mouse(window, "mousemove", left + 2, top + 12));
                window.dispatchEvent(mouse(window, "mouseup", left + 2, top + 12));
                expect(outer.events).to.deep.equal([]);
            }
        });
    });

    ["button", "input"].forEach((kind) => {
        it(`leaves the trigger keys to a nested <${kind}> in a zone without handles`, () => {
            const source = list(document, { label: "Source", names: ["a", "b"] });
            const control = document.createElement(kind);
            source.element("a").appendChild(control);
            control.focus();
            expect(press(control, " ").defaultPrevented).to.equal(false);
            expect(press(control, "Enter").defaultPrevented).to.equal(false);
            expect(source.events).to.deep.equal([]);
        });
    });

    it("reorders the focused item after pickup from a nested drag handle", () => {
        const zone = document.createElement("div");
        const first = document.createElement("div");
        const second = document.createElement("div");
        const handle = document.createElement("div");
        first.appendChild(handle);
        zone.append(first, second);
        document.body.appendChild(zone);
        const finalized: DndEvent[] = [];
        const zoneAction = createHandleZone(zone, {
            items: [{ id: "a" }, { id: "b" }],
            onfinalize: (e) => finalized.push(e),
        });
        const handleCleanup = attachHandle(handle);
        cleanups.push(() => {
            zoneAction.destroy();
            handleCleanup();
            zone.remove();
        });
        handle.focus();
        key(handle, "Enter");
        expect(document.activeElement).to.equal(first);
        expect(press(document.activeElement!, "ArrowDown").defaultPrevented).to.equal(true);
        expect(finalized).to.have.length(1);
        expect(finalized[0].items.map((item) => item.id)).to.deep.equal(["b", "a"]);
        expect(finalized[0].info.id).to.equal("a");
    });
});
