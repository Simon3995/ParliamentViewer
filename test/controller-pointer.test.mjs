import assert from "node:assert/strict";
import test from "node:test";

const eventTargets = new Map();
const elements = new Map();
const drawCalls = [];
const animationFrames = new Map();
let nextFrameId = 1;

function addListener(target, type, listener) {
	const byType = eventTargets.get(target) ?? new Map();
	const listeners = byType.get(type) ?? [];
	listeners.push(listener);
	byType.set(type, listeners);
	eventTargets.set(target, byType);
}

function dispatch(target, type, event = {}) {
	for (const listener of eventTargets.get(target)?.get(type) ?? []) {
		listener(event);
	}
}

const context = {
	globalAlpha: 1,
	globalCompositeOperation: "source-over",
	save() {},
	restore() {},
	setTransform() {},
	clearRect() {
		drawCalls.length = 0;
	},
	drawImage(...args) {
		drawCalls.push({ width: args[3], alpha: this.globalAlpha });
	},
	getTransform() {
		return { inverse: () => ({}) };
	},
};

function element(id) {
	if (!elements.has(id)) {
		elements.set(id, {
			id,
			tagName: "DIV",
			disabled: false,
			checked: false,
			value: "",
			innerHTML: "",
			style: {},
			classList: { add() {}, remove() {} },
			addEventListener(type, listener) {
				addListener(this, type, listener);
			},
			getBoundingClientRect() {
				return { left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100 };
			},
			getContext() {
				return context;
			},
		});
	}
	return elements.get(id);
}

const body = element("body");
globalThis.document = {
	body,
	title: "",
	getElementById: element,
	querySelectorAll: () => [],
	createElement: (tag) => element(`created-${tag}-${elements.size}`),
	addEventListener: (type, listener) => addListener(document, type, listener),
};
globalThis.window = {
	devicePixelRatio: 1,
	location: { href: "https://example.test/" },
	history: { replaceState() {} },
	addEventListener(type, listener) {
		addListener(window, type, listener);
	},
};
globalThis.DOMPoint = class DOMPoint {
	constructor(x, y) {
		this.x = x;
		this.y = y;
	}
	matrixTransform() {
		return { x: this.x, y: this.y };
	}
};
globalThis.requestAnimationFrame = callback => {
	const id = nextFrameId++;
	animationFrames.set(id, callback);
	return id;
};
globalThis.$ = () => ({ on() {} });

const { S } = await import("../src/main.js");
const { Fraction, Parliament } = await import("../src/classes.js");
const canvas = element("canvas");

function setupParliament() {
	const first = new Fraction({ id: "first-party" }, 1);
	const second = new Fraction({ id: "second-party" }, 1);
	const parliament = new Parliament([first, second]);
	// Keep one deterministic seat location rather than relying on geometry layout.
	first.seatCenters = [[1, 0.5]];
	second.seatCenters = [[1.9, 0.5]];
	S.currentTimeline = {};
	S.currentParliament = parliament;
	S.currentHighlight = [];
	S.partyImgs = { "first-party": {}, "second-party": {} };
	S.ctxScale = 1;
	runAnimationFrame();
}

function runAnimationFrame() {
	const entry = animationFrames.entries().next().value;
	assert.ok(entry, "expected a naturally scheduled animation frame");
	const [id, callback] = entry;
	animationFrames.delete(id);
	callback();
}

function pointer(type, pointerType, x = 0.5, y = 0.25, extra = {}) {
	dispatch(canvas, type, { pointerType, clientX: x, clientY: y, ...extra });
}

function drawnSeats() {
	drawCalls.length = 0;
	S.currentParliament.draw();
	assert.equal(drawCalls.length, 2, "the fixture should render two seats");
	return drawCalls;
}

test("touch down does not create hover magnification", () => {
	setupParliament();
	pointer("pointerdown", "touch");

	const seats = drawnSeats();
	assert.ok(seats.every(seat => seat.width < 2), `touch should not enlarge seats, got widths ${seats.map(seat => seat.width)}`);
	assert.deepEqual(seats.map(seat => seat.alpha), [1, 1]);
});

test("touch after mouse hover clears hover but keeps touch selection", () => {
	setupParliament();
	dispatch(window, "pointermove", { pointerType: "mouse", clientX: 0.5, clientY: 0.25, movementX: 0, movementY: 0 });
	runAnimationFrame();
	assert.equal(drawCalls.length, 2, "the mouse hover frame should redraw both seats");
	assert.ok(drawCalls[0].width > 2, "mouse hover should enlarge the first seat before touch");
	assert.equal(animationFrames.size, 0, "the mouse frame has completed");

	pointer("pointerdown", "touch");
	assert.equal(animationFrames.size, 1, "touch down should request a refresh after the prior frame completed");
	runAnimationFrame();
	assert.equal(drawCalls.length, 2, "the touch-down frame should redraw both seats");
	assert.ok(drawCalls.every(seat => seat.width < 2), `touch-down frame retained hover widths ${drawCalls.map(seat => seat.width)}`);
	assert.deepEqual(drawCalls.map(seat => seat.alpha), [1, 1]);

	pointer("pointercancel", "touch");
	if (animationFrames.size) runAnimationFrame();
	assert.equal(drawCalls.length, 2);
	assert.ok(drawCalls.every(seat => seat.width < 2), "cancellation should not restore hover magnification");
	assert.deepEqual(drawCalls.map(seat => seat.alpha), [1, 1]);

	pointer("pointerdown", "touch");
	pointer("pointerup", "touch");
	runAnimationFrame();
	assert.deepEqual(S.currentHighlight, ["first-party"]);
	assert.ok(drawCalls.every(seat => seat.width < 2), "touch selection should not restore hover magnification");
	assert.deepEqual(drawCalls.map(seat => seat.alpha), [1, 0.2]);
});

test("touch down does not change opacity around an existing selection", () => {
	setupParliament();
	S.currentHighlight = ["second-party"];
	pointer("pointerdown", "touch");

	const seats = drawnSeats();
	assert.ok(seats.every(seat => seat.width < 2), `touch should not enlarge seats, got widths ${seats.map(seat => seat.width)}`);
	assert.deepEqual(seats.map(seat => seat.alpha), [0.2, 1]);
});

test("touch cancellation does not leave a hover effect", () => {
	setupParliament();
	pointer("pointerdown", "touch");
	pointer("pointercancel", "touch");

	const seats = drawnSeats();
	assert.ok(seats.every(seat => seat.width < 2), `cancelled touch should not enlarge seats, got widths ${seats.map(seat => seat.width)}`);
	assert.deepEqual(seats.map(seat => seat.alpha), [1, 1]);
});

test("dragging a touch away does not leave a hover effect or select a party", () => {
	setupParliament();
	pointer("pointerdown", "touch");
	dispatch(window, "pointermove", { pointerType: "touch", movementX: 25, movementY: 0 });
	pointer("pointerup", "touch", 50, 50);

	const seats = drawnSeats();
	assert.ok(seats.every(seat => seat.width < 2), `dragged touch should not enlarge seats, got widths ${seats.map(seat => seat.width)}`);
	assert.deepEqual(seats.map(seat => seat.alpha), [1, 1]);
});

test("a valid touch tap still selects the seat and clears hover", () => {
	setupParliament();
	pointer("pointerdown", "touch");
	pointer("pointerup", "touch");

	const seats = drawnSeats();
	assert.ok(seats.every(seat => seat.width < 2));
	assert.deepEqual(seats.map(seat => seat.alpha), [1, 0.2]);
});

test("a valid pen tap still selects the seat", () => {
	setupParliament();
	pointer("pointerdown", "pen");
	pointer("pointerup", "pen");

	assert.deepEqual(S.currentHighlight, ["first-party"]);
	const seats = drawnSeats();
	assert.deepEqual(seats.map(seat => seat.alpha), [1, 0.2]);
});

test("blank touch tap clears selection while mouse hover still enlarges", () => {
	setupParliament();
	pointer("pointerdown", "touch");
	pointer("pointerup", "touch");
	pointer("pointerdown", "touch", 50, 50);
	pointer("pointerup", "touch", 50, 50);
	let seats = drawnSeats();
	assert.ok(seats.every(seat => seat.width < 2));
	assert.deepEqual(seats.map(seat => seat.alpha), [1, 1]);

	dispatch(window, "pointermove", { pointerType: "mouse", clientX: 0.5, clientY: 0.25, movementX: 0, movementY: 0 });
	seats = drawnSeats();
	assert.ok(seats[0].width > 2, "mouse hover should continue to enlarge the hovered seat");
	assert.ok(seats[1].width < 2, "mouse hover should not enlarge the other seat");
	assert.deepEqual(seats.map(seat => seat.alpha), [1, 1]);
});
