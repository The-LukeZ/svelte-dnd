import { TRIGGERS } from "../src/constants";
import type { Options } from "../src/types";
import { alertText, createFrame, createList, failOnListenerErrors, key, mouse, sleepIn } from "./helpers/otherWindow";
import type { NamedItem } from "./helpers/otherWindow";

failOnListenerErrors();

describe("drop-target eligibility", () => {
    const cleanups: (() => void)[] = [];
    afterEach(() =>
        cleanups
            .splice(0)
            .reverse()
            .forEach((cleanup) => cleanup()),
    );

    function list(doc: Document, options: Parameters<typeof createList>[1]): ReturnType<typeof createList> {
        const created = createList(doc, options);
        cleanups.push(() => {
            created.action.destroy();
            created.zone.remove();
        });
        return created;
    }
    function frame() {
        const created = createFrame();
        cleanups.push(() => created.frame.remove());
        return created;
    }
    function grab(created: ReturnType<typeof createList>, name: string): void {
        created.element(name).focus();
        key(created.element(name), "Enter");
    }

    [false, true].forEach((inFrame) => {
        const where = inFrame ? "in an iframe" : "in the same document";
        [{ type: "other" }, { dropFromOthersDisabled: true }].forEach((restriction) => {
            it(`does not move a keyboard-dragged item into ${JSON.stringify(restriction)} ${where}`, () => {
                const targetDoc = inFrame ? frame().doc : document;
                const source = list(targetDoc, { label: "Source", names: ["a"], type: "cards" });
                const target = list(targetDoc, { label: "Target", names: ["b"], type: "cards", ...restriction });
                grab(source, "a");
                const announcement = alertText(targetDoc);
                expect(target.zone.tabIndex).to.equal(-1);
                // A click or application focus can reach a zone even with tabindex=-1.
                target.zone.focus();
                expect(source.names()).to.deep.equal(["a"]);
                expect(target.names()).to.deep.equal(["b"]);
                expect(target.events, "no rejected transfer events").to.deep.equal([]);
                expect(alertText(targetDoc)).to.equal(announcement);
                key(source.win, "Escape");
                expect(source.triggers[source.triggers.length - 1]).to.equal(TRIGGERS.DRAG_STOPPED);
            });
        });
    });

    it("still receives a keyboard item when only pickup is disabled", () => {
        const source = list(document, { label: "Source", names: ["a"] });
        const target = list(document, { label: "Target", names: ["b"], dragDisabled: true });
        grab(source, "a");
        target.zone.focus();
        expect(target.names()).to.include("a");
        key(window, "Escape");
    });

    it("rejects an incoming return to a dropFromOthersDisabled list after moving out", () => {
        const source = list(document, { label: "Source", names: ["a"], dropFromOthersDisabled: true });
        const target = list(document, { label: "Target", names: ["b"] });
        grab(source, "a");
        target.zone.focus();
        // Once the grab has moved out, the old list is an incoming destination and is disabled.
        expect(source.zone.tabIndex).to.equal(-1);
        source.zone.focus();
        expect(source.names()).to.deep.equal([]);
        expect(target.names()).to.include("a");
        key(window, "Escape");
    });

    [false, true].forEach((hasOtherDestination) => {
        it(`does not count or style a zone inside the grabbed item (${hasOtherDestination ? "another valid list" : "no other list"})`, () => {
            const source = list(document, { label: "Source", names: ["a"] });
            const nested = list(document, { label: "Nested", names: ["n"] });
            source.element("a").appendChild(nested.zone);
            if (hasOtherDestination) list(document, { label: "Target", names: ["b"] });
            grab(source, "a");
            expect(nested.zone.tabIndex).to.equal(-1);
            expect(nested.zone.style.outline).to.equal("");
            // the grab announced itself, so the alert exists
            expect(alertText(document)!.includes("or tab to another list")).to.equal(hasOtherDestination);
            nested.zone.focus();
            expect(source.names()).to.deep.equal(["a"]);
            expect(nested.names()).to.deep.equal(["n"]);
            key(window, "Escape");
        });
    });

    function startPointer(source: ReturnType<typeof createList>): void {
        source.element("a").dispatchEvent(mouse(source.win, "mousedown", 50, 15));
        source.win.dispatchEvent(mouse(source.win, "mousemove", 50, 20));
        cleanups.push(() => source.win.dispatchEvent(mouse(source.win, "mouseup", 50, 20)));
    }
    function update(created: ReturnType<typeof createList>, options: Partial<Options<NamedItem>>): void {
        created.action.update({
            items: created.names().map((name) => ({ id: name, name })),
            dropAnimationDisabled: true,
            ...options,
        });
    }

    ["style", "classes", "enable incoming"].forEach((change) => {
        it(`does not style an other-type zone on a mid-drag ${change} change`, () => {
            const source = list(document, {
                label: "Source",
                names: ["a"],
                type: "cards",
                dropAnimationDisabled: true,
            });
            const target = list(document, {
                label: "Target",
                names: ["b"],
                type: "other",
                dropFromOthersDisabled: true,
            });
            startPointer(source);
            update(target, {
                type: "other",
                dropFromOthersDisabled: change !== "enable incoming",
                dropTargetStyle: change === "classes" ? {} : { outline: "solid 4px red" },
                dropTargetClasses: change === "classes" ? ["active-target"] : [],
            });
            expect(target.zone.style.outline).to.equal("");
            expect(target.zone.classList.contains("active-target")).to.equal(false);
            source.win.dispatchEvent(mouse(source.win, "mouseup", 50, 20));
            expect(target.zone.style.outline).to.equal("");
        });
    });

    [false, true].forEach((empty) => {
        const targetNames = empty ? [] : ["b"];
        const description = empty ? "empty" : "populated";
        it(`replaces old ${description} target styles and classes and clears the replacements on drop`, () => {
            const source = list(document, { label: "Source", names: ["a"], dropAnimationDisabled: true });
            const target = list(document, {
                label: "Target",
                names: targetNames,
                dropTargetStyle: { outline: "solid 2px blue" },
                dropTargetClasses: ["old"],
            });
            startPointer(source);
            expect(target.zone.classList.contains("old")).to.equal(true);
            update(target, { dropTargetStyle: { border: "solid 3px red" }, dropTargetClasses: ["new"] });
            expect(target.zone.style.outline).to.equal("");
            expect(target.zone.style.border).not.to.equal("");
            expect(target.zone.classList.contains("old")).to.equal(false);
            expect(target.zone.classList.contains("new")).to.equal(true);
            source.win.dispatchEvent(mouse(source.win, "mouseup", 50, 20));
            expect(target.zone.style.border).to.equal("");
            expect(target.zone.classList.contains("new")).to.equal(false);
            expect(target.zone.classList.contains("old")).to.equal(false);
        });

        it(`removes old ${description} target styling when disabling incoming drops and changing styles together`, () => {
            const source = list(document, { label: "Source", names: ["a"], dropAnimationDisabled: true });
            const target = list(document, { label: "Target", names: targetNames, dropTargetClasses: ["old"] });
            startPointer(source);
            update(target, {
                dropFromOthersDisabled: true,
                dropTargetStyle: { border: "solid 3px red" },
                dropTargetClasses: ["new"],
            });
            expect(target.zone.style.outline).to.equal("");
            expect(target.zone.style.border).to.equal("");
            expect(target.zone.classList.contains("old")).to.equal(false);
            expect(target.zone.classList.contains("new")).to.equal(false);
            source.win.dispatchEvent(mouse(source.win, "mouseup", 50, 20));
            expect(target.zone.classList.contains("old")).to.equal(false);
            expect(target.zone.classList.contains("new")).to.equal(false);
            expect(target.zone.style.outline).to.equal("");
            expect(target.zone.style.border).to.equal("");
        });

        it(`styles an enabled same-type ${description} destination but not a disabled one`, () => {
            const source = list(document, { label: "Source", names: ["a"], dropAnimationDisabled: true });
            const target = list(document, { label: "Target", names: targetNames, dropFromOthersDisabled: true });
            startPointer(source);
            update(target, { dropFromOthersDisabled: true, dropTargetStyle: { border: "solid 3px red" } });
            expect(target.zone.style.border).to.equal("");
            update(target, { dropFromOthersDisabled: false, dropTargetStyle: { border: "solid 3px red" } });
            expect(target.zone.style.border).not.to.equal("");
            update(target, { dropFromOthersDisabled: true, dropTargetStyle: { border: "solid 3px red" } });
            expect(target.zone.style.border).to.equal("");
        });
    });

    describe("a dropFromOthersDisabled zone under the pointer", () => {
        const pointer = { dropAnimationDisabled: true, useCursorForDetection: true };
        function board(dropFromOthersDisabled = true) {
            const outer = list(document, { label: "Outer", names: ["o"], style: { width: "200px" }, ...pointer });
            const nested = list(document, { label: "Nested", names: ["n"], ...pointer, dropFromOthersDisabled });
            outer.element("o").style.height = "200px";
            outer.element("o").appendChild(nested.zone);
            return { outer, nested };
        }
        /** Lets a test disable the zone later. Call it before the zone gets its first event. */
        function disableLater({ action }: ReturnType<typeof createList>): () => void {
            const { update: updateAction } = action;
            let lastOptions: Options<NamedItem>;
            let dropFromOthersDisabled = false;
            action.update = (options) => {
                lastOptions = options;
                updateAction({ ...options, dropFromOthersDisabled });
            };
            return () => {
                dropFromOthersDisabled = true;
                action.update(lastOptions);
            };
        }
        const pointOn = (el: HTMLElement): [number, number] => {
            const { left, top } = el.getBoundingClientRect();
            return [left + 10, top + 10];
        };
        async function pickUp(el: HTMLElement): Promise<void> {
            const [x, y] = pointOn(el);
            el.dispatchEvent(mouse(window, "mousedown", x, y));
            cleanups.push(() => window.dispatchEvent(mouse(window, "mouseup", x, y)));
            window.dispatchEvent(mouse(window, "mousemove", x, y + 5));
            await sleepIn(window, 60);
        }
        async function hover(...point: [number, number]): Promise<void> {
            window.dispatchEvent(mouse(window, "mousemove", ...point));
            await sleepIn(window, 100);
        }
        const drop = () => window.dispatchEvent(mouse(window, "mouseup", 0, 0));

        it("leaves the item to the surrounding zone", async () => {
            const source = list(document, { label: "Source", names: ["a", "s"], ...pointer });
            const { outer, nested } = board();
            await pickUp(source.element("a"));
            await hover(...pointOn(nested.element("n")));
            drop();
            expect(outer.names()).to.have.members(["o", "a"]);
            expect(source.names()).to.deep.equal(["s"]);
            expect(nested.events).to.deep.equal([]);
        });

        it("still takes its own item back from the surrounding zone", async () => {
            const { outer, nested } = board();
            await pickUp(nested.element("n"));
            await hover(150, outer.zone.getBoundingClientRect().top + 20);
            expect(outer.names(), "over the surrounding zone").to.include("n");
            await hover(...pointOn(nested.zone));
            drop();
            expect(nested.names()).to.deep.equal(["n"]);
            expect(outer.names()).to.deep.equal(["o"]);
        });

        it("sends the item back to its origin without a surrounding zone", async () => {
            const source = list(document, { label: "Source", names: ["a", "s"], ...pointer });
            const target = list(document, { label: "Target", names: ["b"], ...pointer, dropFromOthersDisabled: true });
            await pickUp(source.element("a"));
            await hover(...pointOn(target.element("b")));
            drop();
            expect(source.names()).to.deep.equal(["a", "s"]);
            expect(source.triggers[source.triggers.length - 1]).to.equal(TRIGGERS.DROPPED_OUTSIDE_OF_ANY);
            expect(target.events).to.deep.equal([]);
        });

        [true, false].forEach((surrounded) => {
            it(`keeps an item it holds when it gets disabled (${surrounded ? "nested" : "not nested"})`, async () => {
                const source = list(document, { label: "Source", names: ["a", "s"], ...pointer });
                const nested = surrounded
                    ? board(false).nested
                    : list(document, { label: "Target", names: ["n"], ...pointer });
                const disable = disableLater(nested);
                await pickUp(source.element("a"));
                await hover(...pointOn(nested.element("n")));
                expect(nested.names(), "before it is disabled").to.include("a");
                disable();
                await sleepIn(window, 100);
                drop();
                expect(nested.names()).to.have.members(["n", "a"]);
                expect(source.names()).to.deep.equal(["s"]);
            });
        });

        describe("that disables itself at a number of items, the placeholder included", () => {
            function limited() {
                const source = list(document, { label: "Source", names: ["a", "s"], ...pointer });
                const target = list(document, { label: "Target", names: ["b", "c"], ...pointer });
                const { update: updateAction } = target.action;
                target.action.update = (options) =>
                    updateAction({ ...options, dropFromOthersDisabled: options.items.length >= 3 });
                return { source, target };
            }

            it("takes the item once, lets it move within the zone, and takes the drop", async () => {
                const { source, target } = limited();
                await pickUp(source.element("a"));
                await hover(...pointOn(target.element("b")));
                await sleepIn(window, 300);
                expect(target.triggers).to.deep.equal([TRIGGERS.DRAGGED_ENTERED]);
                expect(target.names()).to.deep.equal(["a", "b", "c"]);
                const { left, bottom } = target.element("c").getBoundingClientRect();
                await hover(left + 10, bottom - 3);
                expect(target.names()).to.deep.equal(["b", "c", "a"]);
                drop();
                expect(target.names()).to.deep.equal(["b", "c", "a"]);
                expect(source.names()).to.deep.equal(["s"]);
            });

            it("lets the item leave and come back", async () => {
                const { source, target } = limited();
                await pickUp(source.element("a"));
                await hover(...pointOn(target.element("b")));
                await hover(...pointOn(source.zone));
                expect(target.names()).to.deep.equal(["b", "c"]);
                expect(source.names()).to.deep.equal(["a", "s"]);
                await hover(...pointOn(target.element("b")));
                expect(target.names()).to.deep.equal(["a", "b", "c"]);
            });
        });

        it("does not miss a small move over the middle of an item", async () => {
            const source = list(document, { label: "Source", names: ["a", "tall"], ...pointer });
            const tall = source.element("tall");
            tall.style.height = "300px";
            await pickUp(source.element("a"));
            const { left, top } = tall.getBoundingClientRect();
            await hover(left + 10, top + 147);
            expect(source.names()).to.deep.equal(["a", "tall"]);
            await hover(left + 10, top + 153);
            expect(source.names()).to.deep.equal(["tall", "a"]);
        });

        it("moves within a zone to the index the item had in the zone before", async () => {
            const source = list(document, { label: "Source", names: ["a", "s"], ...pointer });
            const target = list(document, { label: "Target", names: ["b", "c"], ...pointer });
            await pickUp(source.element("a"));
            const b = target.element("b").getBoundingClientRect();
            // index 1 of the source, then index 0 and index 1 of the target
            await hover(b.left + 10, b.top - 5);
            expect(source.names()).to.deep.equal(["s", "a"]);
            await hover(b.left + 10, b.top + 5);
            expect(target.names()).to.deep.equal(["a", "b", "c"]);
            const moved = target.element("b").getBoundingClientRect();
            await hover(moved.left + 10, moved.bottom - 5);
            expect(target.names()).to.deep.equal(["b", "a", "c"]);
        });
    });

    describe("detection by the centre of the dragged element, which morphs", () => {
        /** Moves the pointer by whole steps, so the centre of the dragged element ends up at the given y */
        async function drag(source: ReturnType<typeof createList>, grabAt: number, centreY: number): Promise<void> {
            const el = source.element("a");
            const { left, top, height } = el.getBoundingClientRect();
            const [x, y] = [left + 10, top + grabAt];
            el.dispatchEvent(mouse(window, "mousedown", x, y));
            cleanups.push(() => window.dispatchEvent(mouse(window, "mouseup", x, y)));
            window.dispatchEvent(mouse(window, "mousemove", x, y + 4));
            await sleepIn(window, 60);
            window.dispatchEvent(mouse(window, "mousemove", x, y + centreY - (top + height / 2)));
        }
        function itemHeight(label: string, css: string): void {
            const sheet = document.createElement("style");
            sheet.textContent = `[aria-label="${label}"] > * { ${css} }`;
            document.head.appendChild(sheet);
            cleanups.push(() => sheet.remove());
        }

        it("does not alternate between two zones under a still pointer", async () => {
            const source = list(document, { label: "Source", names: ["a", "s"], dropAnimationDisabled: true });
            const target = list(document, { label: "Target", names: ["b", "c"], dropAnimationDisabled: true });
            itemHeight("Target", "height: 46px !important");
            // 3px into the target. The morph to 46px moves the centre up by about 7px, back over the source.
            await drag(source, 28, target.zone.getBoundingClientRect().top + 3);
            await sleepIn(window, 60);
            expect(target.names()).to.deep.equal(["a", "b", "c"]);
            const eventCount = source.events.length + target.events.length;
            await sleepIn(window, 600);
            expect(source.events.length + target.events.length).to.equal(eventCount);
            expect(target.names()).to.deep.equal(["a", "b", "c"]);
        });

        it("follows the centre within the zone while the element morphs", async () => {
            const source = list(document, { label: "Source", names: ["a", "s"], dropAnimationDisabled: true });
            itemHeight("Source", "height: 200px !important");
            const target = list(document, { label: "Target", names: ["b", "c", "d"], dropAnimationDisabled: true });
            // grabbed at the bottom edge, so the morph to 30px moves the centre down by about 85px, to the middle of c
            await drag(source, 198, target.zone.getBoundingClientRect().top + 3);
            await sleepIn(window, 600);
            expect(target.events[0].detail.items.map(({ name }) => name)).to.deep.equal(["a", "b", "c", "d"]);
            expect(target.names()).to.deep.equal(["b", "c", "a", "d"]);
        });

        it("settles when the size depends on the position", async () => {
            const source = list(document, { label: "Source", names: ["a", "b"], dropAnimationDisabled: true });
            itemHeight("Source", "height: 60px !important");
            itemHeight("Source", '&[aria-label="a"] { height: 200px !important }');
            itemHeight("Source", "&:first-child { height: 30px !important }");
            // the pointer is at 90px. The element is small in the first place, with its centre at about 77px, past b. It is
            // large in the second place, with its centre at about 5px, above b.
            await drag(source, 28, source.zone.getBoundingClientRect().top + 77);
            await sleepIn(window, 800);
            const eventCount = source.events.length;
            await sleepIn(window, 800);
            expect(source.events.length).to.equal(eventCount);
        });
    });

    it("reconciles an empty target in the drag's own iframe", () => {
        const { doc } = frame();
        const source = list(doc, { label: "Source", names: ["a"], dropAnimationDisabled: true });
        const target = list(doc, { label: "Target", names: [], dropTargetClasses: ["old"] });
        startPointer(source);
        expect(target.zone.classList.contains("old")).to.equal(true);
        update(target, { dropTargetStyle: { border: "solid 3px red" }, dropTargetClasses: ["new"] });
        expect(target.zone.classList.contains("old")).to.equal(false);
        expect(target.zone.classList.contains("new")).to.equal(true);
        source.win.dispatchEvent(mouse(source.win, "mouseup", 50, 20));
        expect(target.zone.classList.contains("new")).to.equal(false);
        expect(target.zone.style.border).to.equal("");
    });

    it("keeps the pointer origin styled when incoming drops are disabled", () => {
        const source = list(document, { label: "Source", names: ["a"], dropAnimationDisabled: true });
        startPointer(source);
        update(source, { dropFromOthersDisabled: true });
        expect(source.zone.style.outline).not.to.equal("");
        source.win.dispatchEvent(mouse(source.win, "mouseup", 50, 20));
        expect(source.zone.style.outline).to.equal("");
    });
});
