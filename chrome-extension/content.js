console.log(
  "Job Application Assistant: content script loaded on",
  window.location.href,
);

// Globals 
let cachedJobDescription = null;
let jobDescriptionSent = false;

// --- Design tokens for on-page highlighting ---
// Defined as CSS custom properties on :root, so colors can be changed
// in exactly one place if the visual style needs to evolve later.

const styleTag = document.createElement('style');
styleTag.textContent = `
  :root {
    --jaa-confidence-high: #2e7d32;
    --jaa-confidence-medium: #ed6c02;
    --jaa-confidence-low: #c62828;
    --jaa-outline-width: 2px;
    --jaa-outline-offset: 1px;
  }

  /* Highlights are rules keyed by data attributes, not inline styles, so
     clearing one is just removing the attribute. !important beats site
     rules like react-select's "outline: 0". */
  [data-jaa-confidence] {
    outline: var(--jaa-outline-width) solid var(--jaa-confidence-low) !important;
    outline-offset: var(--jaa-outline-offset) !important;
  }
  [data-jaa-confidence="high"] { outline-color: var(--jaa-confidence-high) !important; }
  [data-jaa-confidence="medium"] { outline-color: var(--jaa-confidence-medium) !important; }
`;
document.head.appendChild(styleTag);

// Frameworks can swap out <head> after load (React hydration), taking our
// rules and every highlight with them, so re-attach before each use.
function ensureStyleTag() {
  if (!styleTag.isConnected) (document.head || document.documentElement).appendChild(styleTag);
}

// --- Highlighting ---

const CONFIDENCE_LEVELS = ["high", "medium", "low"];
// Pixels of vertical misalignment still treated as "side by side".
const SAME_ROW_TOLERANCE = 2;
let radiusRuleCount = 0;
// Field element -> the element we outlined for it, so a refill that picks a
// different target (focus or layout changed) doesn't leave two outlines.
const highlightedTargets = new WeakMap();

function clearHighlight(target) {
  target.removeAttribute("data-jaa-confidence");
  target.removeAttribute("data-jaa-radius");
}

// A choice group's container is often square while its options draw a rounded
// shape (Ashby's Yes/No toggle). Outlines follow border-radius, so borrow the
// options' outer corners. Skipped when rounding would change how the site
// looks: the container paints something, or clips its content.
function borrowCornerRadius(target) {
  const style = window.getComputedStyle(target);
  const clips = style.overflowX !== "visible" || style.overflowY !== "visible";
  if (style.borderRadius !== "0px" || clips || paintsAnything(target)) return;

  const shapes = Array.from(target.children).filter(isOnScreen);
  if (shapes.length === 0) return;
  // "Left corners from the first, right from the last" only holds for one row;
  // a stacked list or a question line above the options would mix shapes.
  const top = shapes[0].getBoundingClientRect().top;
  const oneRow = shapes.every(
    (s) => Math.abs(s.getBoundingClientRect().top - top) <= SAME_ROW_TOLERANCE,
  );
  if (!oneRow) return;

  const first = window.getComputedStyle(shapes[0]);
  const last = window.getComputedStyle(shapes[shapes.length - 1]);
  const corners = [
    first.borderTopLeftRadius,
    last.borderTopRightRadius,
    last.borderBottomRightRadius,
    first.borderBottomLeftRadius,
  ];
  if (corners.some((c) => parseFloat(c) === 0)) return;

  // Appended as text, not insertRule: a re-attached tag is re-parsed from its
  // text, so insertRule rules would vanish (and .sheet is null while detached).
  const id = String(++radiusRuleCount);
  styleTag.textContent += `\n[data-jaa-radius="${id}"] { border-radius: ${corners.join(" ")} !important; }`;
  target.setAttribute("data-jaa-radius", id);
}

function highlightField(target, confidence) {
  const level = CONFIDENCE_LEVELS.includes(confidence) ? confidence : "low";
  target.setAttribute("data-jaa-confidence", level);
}

// `target` is picked before filling: a click can reveal follow-up fields that
// would change which wrapper qualifies.
function highlightUnit(unit, target, confidence) {
  // Highlighting is cosmetic: a failure here must never stop the remaining fills.
  try {
    ensureStyleTag();
    const previous = highlightedTargets.get(unit.el);
    if (previous && previous !== target) clearHighlight(previous);
    highlightedTargets.set(unit.el, target);

    if (unit.controls && !isLoneToggle(unit)) borrowCornerRadius(target);
    highlightField(target, confidence);
  } catch (error) {
    console.error("Job Application Assistant: highlight failed", error);
  }
}

// --- Label/context detection helpers ---

// CSS.escape because ATS ids often contain brackets, e.g. "question_123[]_4".
function getLabelElement(input) {
  const byFor = input.id
    ? document.querySelector(`label[for="${CSS.escape(input.id)}"]`)
    : null;
  return byFor || input.closest("label");
}

function getAssociatedLabel(input) {
  return getLabelElement(input)?.textContent.trim() || null;
}

function getNearbyText(input) {
  let container = input.closest("div, fieldset, li") || input.parentElement;
  if (!container) return null;

  let sibling = container.previousElementSibling;
  let attempts = 0;

  while (sibling && attempts < 3) {
    const text = sibling.textContent?.trim();
    if (text && text.length > 0 && text.length < 150) {
      return text;
    }
    sibling = sibling.previousElementSibling;
    attempts++;
  }

  const containerText = container.textContent?.trim();
  if (containerText && containerText.length > 0 && containerText.length < 150) {
    return containerText;
  }

  return null;
}

// Labels of the fields that sit right next to this one (e.g. "Country" grouped
// with "Phone"). Walks up from the input until it reaches the smallest ancestor
// that also contains another fillable field — that ancestor is the field's group.
// Works with or without <fieldset>, so it isn't tied to any one site's markup.
const MAX_GROUP_SIZE = 3;

function getGroupContext(input) {
  let ancestor = input.parentElement;

  while (ancestor && ancestor !== document.body) {
    const otherFields = Array.from(
      ancestor.querySelectorAll("input, textarea, select"),
    ).filter((other) => other !== input && isFillableField(other));

    if (otherFields.length > 0) {
      // Too many neighbours means we've climbed into a whole form section,
      // not a small related group — that context would be noise.
      if (otherFields.length > MAX_GROUP_SIZE) return null;

      const legend = ancestor.matches("fieldset")
        ? ancestor.querySelector("legend")?.textContent.trim() || null
        : null;
      const otherLabels = otherFields
        .map(
          (other) =>
            getAssociatedLabel(other) ||
            other.getAttribute("aria-label") ||
            other.placeholder ||
            null,
        )
        .filter(Boolean);

      if (!legend && otherLabels.length === 0) return null;
      return { legend, otherLabels };
    }

    ancestor = ancestor.parentElement;
  }

  return null;
}

// The choices a native <select> offers, as the text a person sees — so the model
// can pick one exactly instead of guessing free text. Skips disabled options and
// placeholders like <option value="">Select...</option>. fillNativeSelect() later
// matches this text back to the option and sets its underlying .value.
const MAX_SELECT_OPTIONS = 30;

function getSelectOptions(input) {
  if (input.tagName !== "SELECT") return null;
  return Array.from(input.options)
    .filter((opt) => !opt.disabled && opt.value !== "")
    .map((opt) => opt.text.trim())
    .filter(Boolean);
}

// Type-to-search dropdowns (react-select, MUI Autocomplete, Headless UI, etc.)
// identify themselves with these standard ARIA attributes.
function isCombobox(input) {
  const autocomplete = input.getAttribute("aria-autocomplete");
  return (
    input.getAttribute("role") === "combobox" ||
    autocomplete === "list" ||
    autocomplete === "both"
  );
}

function isVisible(el) {
  const style = window.getComputedStyle(el);
  return (
    style.display !== "none" &&
    style.visibility !== "hidden" &&
    el.offsetParent !== null
  );
}

const EEO_KEYWORDS = [
  "transgender",
  "race",
  "ethnicity",
  "hispanic",
  "latino",
  "veteran",
  "disability",
  "gender identity",
  "gender",
  "sexual orientation",
  // Option-level signals, for when the group's question isn't found.
  // "male" is left out on purpose: it would match far too much.
  "female",
  "non-binary",
  "self-identify",
];

function isLikelyEeoField(labelText) {
  if (!labelText) return false;
  const lower = labelText.toLowerCase();
  return EEO_KEYWORDS.some((keyword) => lower.includes(keyword));
}

// --- Choice controls: radios, checkboxes and Yes/No toggle buttons ---

const CHOICE_SELECTOR =
  'input[type="radio"], input[type="checkbox"], [role="radio"], [role="checkbox"], [role="switch"]';
const YES_NO = /^(yes|no)$/i;

// Some ATSs (e.g. Ashby) render a Yes/No question as two plain <button>s with no
// ARIA role. Requiring every sibling button to read Yes or No keeps this from
// catching ordinary buttons like "Add another".
function isYesNoButton(el) {
  if (el.tagName !== "BUTTON" || el.hasAttribute("role") || !el.parentElement) return false;
  if (!YES_NO.test(el.textContent.trim())) return false;
  const siblings = Array.from(el.parentElement.children).filter((c) => c.tagName === "BUTTON");
  return siblings.length >= 2 && siblings.every((b) => YES_NO.test(b.textContent.trim()));
}

function isChoiceControl(el) {
  return el.matches(CHOICE_SELECTOR) || isYesNoButton(el);
}

// A <button> with no type attribute defaults to "submit", so clicking one inside
// a form would send the application. Human-in-the-loop: never click those.
function isFormSubmitButton(el) {
  return el.tagName === "BUTTON" && el.type === "submit" && el.form !== null;
}

// --- THE SINGLE SHARED FILTER — used for both detection AND filling ---
// This must be the ONLY place this logic is defined, so indexes always match.

function isFillableField(input) {
  if (isChoiceControl(input)) {
    // Styled radios often hide the real input and show only its label, and ARIA
    // radio groups set tabIndex -1 on unselected options, so the checks differ.
    const label = input.tagName === "INPUT" ? getLabelElement(input) : null;
    return (
      !input.disabled &&
      input.getAttribute("aria-hidden") !== "true" &&
      !isFormSubmitButton(input) &&
      (isVisible(input) || (label !== null && isVisible(label)))
    );
  }
  return (
    ["INPUT", "TEXTAREA", "SELECT"].includes(input.tagName) &&
    input.type !== "hidden" &&
    input.type !== "submit" &&
    input.type !== "button" &&
    input.type !== "file" &&
    input.getAttribute("aria-hidden") !== "true" &&
    input.tabIndex !== -1 &&
    isVisible(input)
  );
}

// --- Field units: what the model sees as ONE question ---
// A unit is a single input ({ el }) or a group of choice controls
// ({ el, controls }). Scan and fill both build this list, so fieldIndex means
// the same thing on both sides.

const FIELD_SELECTOR = `input, textarea, select, button, ${CHOICE_SELECTOR}`;

// Mirrored by CHOICE_TYPES in job-app-assistant/src/app/api/map-fields/route.ts; update both.
function getChoiceType(control) {
  if (control.tagName === "INPUT") return control.type; // "radio" | "checkbox"
  return control.getAttribute("role") || "toggle_buttons";
}

// Radios that share a name are one question by definition, and so are checkboxes
// that share one (Lever). Otherwise fall back to the fieldset/ARIA group, then
// to the buttons' shared parent (Yes/No toggles).
function getChoiceGroupKey(control, nameCounts) {
  if (control.tagName === "INPUT" && control.name && nameCounts.get(control.name) > 1) {
    return `${control.type}:${control.name}`;
  }
  if (isYesNoButton(control)) return control.parentElement;
  return control.closest('fieldset, [role="radiogroup"], [role="group"]') || control;
}

function collectFieldUnits() {
  const candidates = Array.from(document.querySelectorAll(FIELD_SELECTOR)).filter(isFillableField);

  const nameCounts = new Map();
  for (const el of candidates) {
    if (el.tagName === "INPUT" && isChoiceControl(el) && el.name) {
      nameCounts.set(el.name, (nameCounts.get(el.name) || 0) + 1);
    }
  }

  const units = [];
  const groups = new Map();
  for (const el of candidates) {
    if (!isChoiceControl(el)) {
      units.push({ el });
      continue;
    }
    const key = getChoiceGroupKey(el, nameCounts);
    let unit = groups.get(key);
    if (!unit) {
      // The group takes the position of its first control, keeping page order.
      unit = { el, controls: [] };
      groups.set(key, unit);
      units.push(unit);
    }
    unit.controls.push(el);
  }
  return units;
}

// A single checkbox or switch is a yes/no statement ("I agree to..."), so its
// label is the question rather than an option.
function isLoneToggle(unit) {
  return (
    unit.controls.length === 1 &&
    ["checkbox", "switch"].includes(getChoiceType(unit.controls[0]))
  );
}

function isMultiSelect(unit) {
  return unit.controls.length > 1 && getChoiceType(unit.controls[0]) === "checkbox";
}

function getChoiceLabel(control) {
  if (control.tagName === "INPUT") {
    // A checkbox with no value attribute reports "on", which is no use as a label.
    const value = control.value !== "on" ? control.value : null;
    return getAssociatedLabel(control) || control.getAttribute("aria-label") || value || null;
  }
  return control.getAttribute("aria-label") || control.textContent.trim() || null;
}

function getCommonAncestor(elements) {
  let ancestor = elements[0].parentElement;
  while (ancestor && !elements.every((el) => ancestor.contains(el))) {
    ancestor = ancestor.parentElement;
  }
  return ancestor || document.body;
}

// The group's question, not an option's text: a <legend> or ARIA group label if
// the site provides one, otherwise the text just above the options.
function getChoiceQuestion(unit) {
  if (isLoneToggle(unit)) return getChoiceLabel(unit.controls[0]);

  const group = unit.controls[0].closest('fieldset, [role="radiogroup"], [role="group"]');
  if (group && unit.controls.every((c) => group.contains(c))) {
    const legend = group.matches("fieldset")
      ? group.querySelector("legend")?.textContent.trim()
      : null;
    const labelledById = group.getAttribute("aria-labelledby")?.split(" ")[0];
    const labelledBy = labelledById
      ? document.getElementById(labelledById)?.textContent.trim()
      : null;
    const text = legend || group.getAttribute("aria-label") || labelledBy;
    if (text) return text;
  }
  return getNearbyText(getCommonAncestor(unit.controls));
}

// Below this size an element is a hidden stand-in (opacity 0, 1px, clipped),
// not something a person can see an outline on.
const MIN_VISIBLE_SIZE = 4;
// Shorter than this, a wrapper is an inner piece (react-select's search span), not the control.
const MIN_CONTROL_HEIGHT = 28;
// Growing past this width (vs. the first control-sized wrapper) means page layout, not the control.
const MAX_CONTROL_GROWTH = 1.5;
// Pixels two wrappers' heights may differ and still be "the same box".
const SAME_HEIGHT_TOLERANCE = 2;
// Safety net for the walk up; the real stop is reaching another field or label.
const MAX_WRAPPER_DEPTH = 8;

// Known ATS markup where the box a person sees isn't the field itself. Checked
// before any guessing, because cards, rows and help text share the same paint.
const KNOWN_FIELD_BOXES = {
  "greenhouse.io": [
    ".input-wrapper", // text field with the label inset in the box
    ".select__container", // react-select dropdown with the label inset in the box
  ],
};

function getKnownFieldBoxSelectors() {
  const host = window.location.hostname;
  const entry = Object.entries(KNOWN_FIELD_BOXES).find(
    ([domain]) => host === domain || host.endsWith(`.${domain}`),
  );
  return entry ? entry[1] : [];
}

// opacity 0 counts as hidden: it hides the element's own outline too.
function isOnScreen(el) {
  const rect = el.getBoundingClientRect();
  return (
    rect.width >= MIN_VISIBLE_SIZE &&
    rect.height >= MIN_VISIBLE_SIZE &&
    window.getComputedStyle(el).opacity !== "0"
  );
}

// Alpha 0 in either syntax: legacy "rgba(r, g, b, 0)" or modern "oklch(… / 0)".
// The "rgba" prefix matters: opaque black "rgb(0, 0, 0)" also ends in ", 0)".
const isTransparent = (color) =>
  color === "transparent" ||
  /^rgba\(.*,\s*0(\.0+)?\)$/.test(color) ||
  /\/\s*0(\.0+)?%?\)$/.test(color);

function hasVisibleBorder(style) {
  return ["Top", "Right", "Bottom", "Left"].some(
    (side) =>
      parseFloat(style[`border${side}Width`]) > 0 &&
      style[`border${side}Style`] !== "none" &&
      !isTransparent(style[`border${side}Color`]),
  );
}

// Used only to protect the site's look: rounding a container that paints
// anything (border, outline, shadow, fill) would visibly change it.
function paintsAnything(el) {
  const style = window.getComputedStyle(el);
  // Our own highlight is an outline too; it must not count on a refill.
  const hasOutline =
    !el.hasAttribute("data-jaa-confidence") &&
    style.outlineStyle !== "none" &&
    parseFloat(style.outlineWidth) > 0;
  return (
    hasVisibleBorder(style) ||
    hasOutline ||
    style.boxShadow !== "none" ||
    !isTransparent(style.backgroundColor)
  );
}

// Holds this field and nothing else a person would read as another question.
function holdsOnlyField(node, el) {
  const ownLabel = getLabelElement(el);
  // Count only fillable fields: react-select keeps a hidden <input> nearby.
  const fieldCount = Array.from(node.querySelectorAll(FIELD_SELECTOR)).filter(isFillableField).length;
  const foreignLabel = Array.from(node.querySelectorAll("label")).some((l) => l !== ownLabel);
  return fieldCount <= 1 && !foreignLabel;
}

// The ancestors that belong to this field alone, innermost first.
function getFieldWrappers(el) {
  const wrappers = [];
  let node = el.parentElement;
  for (let depth = 0; node && depth < MAX_WRAPPER_DEPTH; depth++) {
    if (!holdsOnlyField(node, el)) break;
    wrappers.push(node);
    node = node.parentElement;
  }
  return wrappers;
}

// Fallback for a hidden field: start at the smallest wrapper tall enough to be
// a control, then grow while the wrapper is the same box with extra nesting.
function getControlSizedWrapper(el) {
  const ownLabel = getLabelElement(el);
  // Without a known box, a wrapper around label + field is the form row.
  const candidates = getFieldWrappers(el).filter(
    (w) => isOnScreen(w) && !(ownLabel && w.contains(ownLabel)),
  );
  const startIndex = candidates.findIndex(
    (w) => w.getBoundingClientRect().height >= MIN_CONTROL_HEIGHT,
  );
  if (startIndex === -1) return candidates[candidates.length - 1] || null;

  const start = candidates[startIndex].getBoundingClientRect();
  let best = candidates[startIndex];
  for (const wrapper of candidates.slice(startIndex + 1)) {
    const rect = wrapper.getBoundingClientRect();
    const sameBox =
      Math.abs(rect.height - start.height) <= SAME_HEIGHT_TOLERANCE &&
      rect.width <= start.width * MAX_CONTROL_GROWTH;
    if (!sameBox) break;
    best = wrapper;
  }
  return best;
}

// Many sites layer a styled box over a small or hidden real input, so an
// outline on the input itself is clipped or invisible. Find the box instead.
function getVisibleControl(el) {
  const knownSelectors = getKnownFieldBoxSelectors();
  if (knownSelectors.length > 0) {
    const knownBox = el.closest(knownSelectors.join(", "));
    if (knownBox && isOnScreen(knownBox) && holdsOnlyField(knownBox, el)) return knownBox;
  }

  // ARIA 1.0 pattern: the wrapper, not the inner textbox, has role="combobox".
  const comboWrapper = el.parentElement?.closest('[role="combobox"]');
  if (comboWrapper && isOnScreen(comboWrapper)) return comboWrapper;

  // A visible field is its own box (plain inputs, Lever's select, Ashby's combobox).
  if (isOnScreen(el)) return el;

  // A hidden <select>'s replacement is a sibling that announces itself as a
  // control; paint can't tell it apart from error or help text.
  if (el.tagName === "SELECT") {
    const replacement = Array.from(el.parentElement?.children || []).find(
      (s) =>
        s !== el &&
        isOnScreen(s) &&
        s.matches('button, [role="combobox"], [role="listbox"], [role="button"]') &&
        !Array.from(s.querySelectorAll(FIELD_SELECTOR)).some(isFillableField),
    );
    if (replacement) return replacement;
  }

  return getControlSizedWrapper(el) || el;
}

// Outline the whole group, not each tiny (often hidden) radio.
function getHighlightTarget(unit) {
  if (!unit.controls) return getVisibleControl(unit.el);
  if (isLoneToggle(unit)) {
    const control = unit.controls[0];
    return (control.tagName === "INPUT" && getLabelElement(control)) || control;
  }
  return getCommonAncestor(unit.controls);
}

// --- Fill helpers ---

function fillNativeSelect(selectEl, value) {
  const options = Array.from(selectEl.options);
  const match = options.find(
    (opt) =>
      opt.textContent.trim().toLowerCase() === value.trim().toLowerCase(),
  );

  if (!match) {
    const partialMatch = options.find((opt) =>
      opt.textContent.trim().toLowerCase().includes(value.trim().toLowerCase()),
    );
    if (!partialMatch) return false;
    selectEl.value = partialMatch.value;
  } else {
    selectEl.value = match.value;
  }

  selectEl.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

function setNativeValue(element, value) {
  const prototype = Object.getPrototypeOf(element);
  const descriptor = Object.getOwnPropertyDescriptor(prototype, "value");
  const nativeSetter = descriptor?.set;

  if (nativeSetter) {
    nativeSetter.call(element, value);
  } else {
    element.value = value;
  }

  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

// Last resort for dropdowns that don't use ARIA roles at all. ARIA options are
// already handled (scoped, best-match-first) by getVisibleOptions + pickBestOption,
// so this only looks at generic list-like elements — and only accepts an EXACT
// text match, because selectors this broad match lots of unrelated page content.
function findNonAriaOption(value) {
  const target = value.trim().toLowerCase();
  const candidates = document.querySelectorAll(
    'li, [role="listbox"] *, [class*="option" i]',
  );
  return (
    Array.from(candidates).find(
      (el) =>
        el.textContent?.trim().toLowerCase() === target && isVisible(el),
    ) || null
  );
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A real mouse click is a sequence of events, not just "click". Many widgets
// listen for an earlier one: react-select opens on mousedown, Radix on pointerdown.
function simulateClick(el) {
  const opts = { bubbles: true, cancelable: true, view: window, button: 0 };
  el.dispatchEvent(new PointerEvent("pointerdown", opts));
  el.dispatchEvent(new MouseEvent("mousedown", opts));
  el.dispatchEvent(new PointerEvent("pointerup", opts));
  el.dispatchEvent(new MouseEvent("mouseup", opts));
  el.dispatchEvent(new MouseEvent("click", opts));
}

function pressKey(el, key) {
  el.dispatchEvent(
    new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true }),
  );
}

// Visible [role="option"] elements for this combobox. Prefer the listbox the
// input points at (aria-controls / aria-owns) so we never click an option that
// belongs to a different dropdown; fall back to the whole page.
function getVisibleOptions(input) {
  const listboxId =
    input.getAttribute("aria-controls") || input.getAttribute("aria-owns");
  const listbox = listboxId ? document.getElementById(listboxId) : null;

  if (listbox) {
    const scoped = Array.from(listbox.querySelectorAll('[role="option"]')).filter(isVisible);
    if (scoped.length > 0) return scoped;
  }
  return Array.from(document.querySelectorAll('[role="option"]')).filter(isVisible);
}

// Lists often render a beat after opening (or after a network search), so poll
// briefly instead of waiting one fixed amount of time.
async function waitForOptions(input, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const options = getVisibleOptions(input);
    if (options.length > 0) return options;
    await wait(100);
  }
  return [];
}

// Exact text first, then "starts with", then "contains" — so "United States"
// picks "United States +1" rather than some longer option that merely contains it.
// Short answers ("No", "Yes", "Male") are where loose matching goes wrong, so:
// - matches must be whole words: "No" won't match "None of the above", and
//   "Male" won't match "Female" (a length check alone can't stop that one)
// - "contains" is skipped for short plain WORDS (under 4 letters), since a bare
//   "No" or "Yes" inside a longer sentence is usually a different answer; codes
//   like "+1" still use it
// - for "starts with", the SHORTEST option wins, so "United States" picks
//   "United States +1" over "United States Minor Outlying Islands +1"
// - for "contains", the list's own order wins: when several options share a
//   value (many countries are "+1"), sites put the common choice first
const MIN_CONTAINS_LENGTH = 4;

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function pickBestOption(options, value, getText = (o) => o.textContent) {
  const target = value.trim().toLowerCase();
  if (!target) return null;

  const text = (o) => getText(o).trim().toLowerCase();
  const word = escapeRegExp(target);
  const startsWithWord = new RegExp(`^${word}(?![a-z0-9])`);
  const containsWord = new RegExp(`(?<![a-z0-9])${word}(?![a-z0-9])`);
  const shortest = (matches) =>
    matches.sort((a, b) => text(a).length - text(b).length)[0] || null;

  return (
    options.find((o) => text(o) === target) ||
    shortest(options.filter((o) => startsWithWord.test(text(o)))) ||
    ((target.length >= MIN_CONTAINS_LENGTH || /[^a-z]/.test(target)) &&
      options.find((o) => containsWord.test(text(o)))) ||
    null
  );
}

async function fillInteractiveWidget(input, value) {
  input.focus();
  simulateClick(input); // open the list the way a real click would
  setNativeValue(input, value); // type the search text to filter it

  let options = await waitForOptions(input, 1000);
  if (options.length === 0) {
    // Standard ARIA combobox keyboard behaviour: ArrowDown opens the list.
    pressKey(input, "ArrowDown");
    options = await waitForOptions(input, 1000);
  }

  const match = pickBestOption(options, value) || findNonAriaOption(value);

  if (match) {
    simulateClick(match);
    return true;
  }

  // Don't leave our search text behind where it looks like a real answer.
  setNativeValue(input, "");
  pressKey(input, "Escape");
  input.blur();
  return false;
}

async function fillField(input, value) {
  if (input.tagName === "SELECT") {
    return fillNativeSelect(input, value);
  }

  // A combobox accepts any typed text as its search query, so "the input holds
  // my text" does NOT mean an option was chosen. Always go pick the option.
  if (isCombobox(input)) {
    return await fillInteractiveWidget(input, value);
  }

  setNativeValue(input, value);

  await new Promise((resolve) => setTimeout(resolve, 150));

  if (input.value === value) {
    return true;
  }

  // Masked inputs reformat what we typed (phone "5551234567" becomes
  // "(555) 123-4567", dates gain slashes). The value is different but it's
  // there, so the fill worked — don't hand it to the widget path, which would
  // clear it on failure. Only an input that rejected our text entirely is
  // treated as a possible non-ARIA widget.
  if (input.value.trim() !== "") {
    return true;
  }

  return await fillInteractiveWidget(input, value);
}

// Plain <button> toggles often keep their state only in a class name, so there
// is nothing we can read back; those are trusted after the click.
function hasReadableState(control) {
  return (
    control.tagName === "INPUT" ||
    control.hasAttribute("aria-checked") ||
    control.hasAttribute("aria-pressed")
  );
}

function isChoiceSelected(control) {
  if (control.tagName === "INPUT") return control.checked;
  const state = control.getAttribute("aria-checked") ?? control.getAttribute("aria-pressed");
  return state === "true";
}

// Setting .checked changes the box, but React never hears about it, so the form
// would submit the old value. .click() runs the browser's own toggle AND fires
// the click event React's onChange listens to for radios and checkboxes.
function clickChoice(control) {
  if (isFormSubmitButton(control)) return;
  if (control.tagName === "INPUT") control.click();
  else simulateClick(control);
}

// Never undoes a choice already on the page: it only ticks boxes, and a radio
// group that already has an answer is left alone. Returning false when the page
// disagrees with the model gives a low outline, so the person takes a look.
async function fillChoiceGroup(unit, value) {
  if (isLoneToggle(unit)) {
    const control = unit.controls[0];
    const wantOn = /^(yes|true|checked)$/i.test(value.trim());
    // "No" on a pre-ticked box: leave it, but don't report it as matching.
    if (!wantOn) return !(hasReadableState(control) && isChoiceSelected(control));
    if (!isChoiceSelected(control)) clickChoice(control);
    await wait(50);
    return !hasReadableState(control) || isChoiceSelected(control);
  }

  // Checkbox groups can take several answers, sent as "A | B" (see map-fields).
  const wanted = isMultiSelect(unit) ? value.split("|") : [value];
  const options = unit.controls.map((control) => ({ control, label: getChoiceLabel(control) || "" }));
  const picks = new Set(
    wanted.map((w) => pickBestOption(options, w, (o) => o.label)).filter(Boolean),
  );
  if (picks.size === 0) return false;

  // Clicking one radio unselects the others, so in a single-choice group an
  // existing answer would be silently overwritten. Leave it instead.
  if (!isMultiSelect(unit)) {
    const pickedControls = new Set(Array.from(picks, (p) => p.control));
    const alreadyChosen = unit.controls.find((c) => hasReadableState(c) && isChoiceSelected(c));
    if (alreadyChosen) return pickedControls.has(alreadyChosen);
  }

  for (const { control } of picks) {
    if (!isChoiceSelected(control)) clickChoice(control);
  }
  await wait(50);
  return Array.from(picks).every(
    ({ control }) => !hasReadableState(control) || isChoiceSelected(control),
  );
}

function fillUnit(unit, value) {
  return unit.controls ? fillChoiceGroup(unit, value) : fillField(unit.el, value);
}

// --- Field scanning — only sends NEWLY discovered fields, to control cost ---

const alreadyRequestedFields = new Set();

function extractJobDescription() {
  // Common, fairly reliable selectors across major ATS platforms —
  // checked in order, first match wins.
  const knownSelectors = [
    '[class*="job-description" i]',
    '[class*="jobDescription" i]',
    '#content .job__description',
    '[data-testid*="job-description" i]',
    'article',
  ];

  for (const selector of knownSelectors) {
    const el = document.querySelector(selector);
    if (el && isVisible(el)) {
      const text = el.textContent?.trim();
      if (text && text.length > 200) {
        return text;
      }
    }
  }

  // Fallback: find the largest block of visible text on the page,
  // under the assumption that the JD is usually the longest
  // continuous piece of content on an application/job page.
  const candidates = document.querySelectorAll('div, section, article');
  let best = null;
  let bestLength = 0;

  candidates.forEach((el) => {
    if (!isVisible(el)) return;
    // Skip containers that themselves contain form fields —
    // we want prose, not the application form itself.
    if (el.querySelector('input, textarea, select')) return;

    const text = el.textContent?.trim() || '';
    if (text.length > bestLength) {
      bestLength = text.length;
      best = text;
    }
  });

  return bestLength > 200 ? best : null;
}

// Shape mirrored by ScannedField in job-app-assistant/src/types/form-fields.ts; update both.
function describeField(input, index) {
  const associatedLabel = getAssociatedLabel(input);
  const selectOptions = getSelectOptions(input);
  const nearbyText = getNearbyText(input);
  return {
    index,
    tag: input.tagName,
    type: input.type || null,
    name: input.name || null,
    id: input.id || null,
    placeholder: input.placeholder || null,
    ariaLabel: input.getAttribute("aria-label") || null,
    associatedLabel,
    nearbyText,
    groupContext: getGroupContext(input),
    // Long lists (schools, countries) would cost thousands of tokens, so
    // only send the list when it's short; optionCount still tells the model
    // it's a dropdown, and fillNativeSelect() matches its free-text answer.
    options:
      selectOptions && selectOptions.length <= MAX_SELECT_OPTIONS
        ? selectOptions
        : null,
    optionCount: selectOptions ? selectOptions.length : null,
    multiSelect: false,
    isLikelyEeo: isLikelyEeoField(associatedLabel || nearbyText),
  };
}

// One field per group: the question as its label and each control as an option,
// so the model sees "Authorized to work? [Yes, No]" instead of two fields "Yes", "No".
function describeChoiceGroup(unit, index) {
  const first = unit.controls[0];
  const question = getChoiceQuestion(unit);
  const options = isLoneToggle(unit)
    ? ["Yes", "No"]
    : unit.controls.map(getChoiceLabel).filter(Boolean);
  return {
    index,
    tag: first.tagName,
    type: getChoiceType(first),
    name: first.name || null,
    id: first.id || null,
    placeholder: null,
    ariaLabel: null,
    associatedLabel: question,
    nearbyText: null,
    groupContext: null,
    options: options.length <= MAX_SELECT_OPTIONS ? options : null,
    optionCount: options.length,
    multiSelect: isMultiSelect(unit),
    // Options are a stronger EEO signal than a question found by guesswork
    // ("Decline to self-identify"), and this data must never reach the model.
    isLikelyEeo: isLikelyEeoField(question) || options.some(isLikelyEeoField),
  };
}

// Every value getChoiceType() can return.
const CHOICE_FIELD_TYPES = ["radio", "checkbox", "switch", "toggle_buttons"];

// Yes/No button groups have no id or name, and if their question isn't found
// they'd all share "||" and be skipped on rescans, so add their options.
// Only for choice groups: a <select> whose list changes must not be re-sent.
function fieldSignature(fieldData) {
  const base = `${fieldData.id || ""}|${fieldData.name || ""}|${fieldData.associatedLabel || ""}`;
  if (!CHOICE_FIELD_TYPES.includes(fieldData.type)) return base;
  return `${base}|${(fieldData.options || []).join(",")}`;
}

// Custom dropdowns (react-select etc.) only put their options in the DOM while
// open, so open the list, read it, and close it again.
async function readComboboxOptions(input) {
  const previouslyFocused = document.activeElement;

  input.focus({ preventScroll: true });
  simulateClick(input);
  let options = await waitForOptions(input, 300);
  if (options.length === 0) {
    pressKey(input, "ArrowDown");
    options = await waitForOptions(input, 300);
  }
  const texts = options.map((o) => o.textContent.trim()).filter(Boolean);

  // Blur closes react-select, MUI and Headless UI lists. Escape bubbles up and
  // can close a modal holding the whole form, so it's only a fallback.
  input.blur();
  await wait(50);
  if (getVisibleOptions(input).length > 0) pressKey(input, "Escape");

  // Give focus back so a rescan never pulls the cursor out of a field being typed in.
  if (previouslyFocused && previouslyFocused !== document.body) {
    previouslyFocused.focus({ preventScroll: true });
  }

  // Dropdowns that load options as you type (e.g. location search) show none here.
  // Duplicates are dropped, so optionCount can undercount (many "+1" country codes).
  if (texts.length === 0) return null;
  return [...new Set(texts)];
}

// A debounce timer set before the observer was paused can still fire mid-scan.
// This guard stops a second scan from overlapping; it runs after instead.
let scanInProgress = false;
let rescanRequested = false;

async function scanAndReportFields() {
  if (scanInProgress) {
    rescanRequested = true;
    return;
  }
  scanInProgress = true;
  try {
    await scanAndReportFieldsOnce();
  } finally {
    scanInProgress = false;
  }
  if (rescanRequested) {
    rescanRequested = false;
    scanAndReportFields().catch(console.error);
  }
}

async function scanAndReportFieldsOnce() {
  const units = collectFieldUnits();
  const allFields = units.map((unit, index) =>
    unit.controls ? describeChoiceGroup(unit, index) : describeField(unit.el, index),
  );

  const newFields = allFields.filter(
    (f) => !alreadyRequestedFields.has(fieldSignature(f)),
  );

  // Only extract the JD once — cache it, don't redo this work on every scan
  if (!cachedJobDescription) {
    cachedJobDescription = extractJobDescription();
  }

  if (newFields.length === 0) {
    return;
  }

  newFields.forEach((f) => alreadyRequestedFields.add(fieldSignature(f)));

  // One at a time, so only one list is ever open. Only new fields are opened,
  // so a rescan doesn't reopen them. EEO fields skip the mapping call anyway.
  // The observer is paused so our own open/close doesn't trigger a rescan.
  observer.disconnect();
  console.time("readComboboxOptions");
  try {
    for (const field of newFields) {
      const unit = units[field.index];
      if (unit.controls || field.tag === "SELECT" || field.isLikelyEeo || !isCombobox(unit.el)) continue;
      const input = unit.el;

      const comboOptions = await readComboboxOptions(input);
      if (!comboOptions) continue;
      field.optionCount = comboOptions.length;
      field.options = comboOptions.length <= MAX_SELECT_OPTIONS ? comboOptions : null;
    }
  } finally {
    console.timeEnd("readComboboxOptions");
    observer.observe(document.body, OBSERVER_OPTIONS);
  }

  // Only include the JD in the payload the FIRST time we send it —
  // the backend can hold onto it from there (see note below).
  const payload = {
    type: "FIELDS_DETECTED",
    fields: newFields,
  };

  if (!jobDescriptionSent && cachedJobDescription) {
    payload.jobDescription = cachedJobDescription;
    jobDescriptionSent = true;
  }

  console.log(`Found ${newFields.length} NEW form field(s), sending to background worker...`);

  chrome.runtime.sendMessage(payload, (response) => {
    console.log("Background worker responded:", response);
  });
}

// --- Watch for dynamically-added content (tabs, multi-step forms, etc.) ---

let debounceTimer = null;
const OBSERVER_OPTIONS = { childList: true, subtree: true };

const observer = new MutationObserver(() => {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    scanAndReportFields().catch(console.error);
  }, 500);
});

observer.observe(document.body, OBSERVER_OPTIONS);

// Run once immediately, in case the page is already fully rendered. This must
// come after `observer` is declared, since the scan pauses it.
scanAndReportFields().catch(console.error);

// --- Fill listener ---

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "FILL_FIELDS") {
    console.log("Received fill instructions:", message.mappings);

    // Snapshot once: a click on "Yes" can reveal follow-up fields mid-fill,
    // and those must not shift the indexes of the fields still to fill.
    const units = collectFieldUnits();

    (async () => {
      for (const mapping of message.mappings) {
        const unit = units[mapping.fieldIndex];
        if (!unit) continue;
        const highlightTarget = getHighlightTarget(unit);

        if (!mapping.value) {
          // Nothing filled, but still mark it so you know we looked at it
          highlightUnit(unit, highlightTarget, 'low');
          continue;
        }

        const success = await fillUnit(unit, mapping.value);
        // A failed fill gets a low outline too, so it's visibly "needs you".
        highlightUnit(unit, highlightTarget, success ? mapping.confidence : 'low');
        console.log(
          `Field ${mapping.fieldIndex}: ${success ? "filled" : "FAILED"} with "${mapping.value}"`,
        );
      }
    })();

    sendResponse({ status: "fill_complete" });
  }
  return true;
});
