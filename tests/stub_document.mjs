import { StubDialog } from "./stub_dialog.mjs";
import { StubElement } from "./stub_element.mjs";

export class StubDocument {
  static START_TAG = /<[a-z][a-z0-9-]*((?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/gi;

  static fromHtml(html, url = "http://localhost:8080/") {
    const ids = new Set();
    for (const match of html.matchAll(/\sid="([^"]+)"/g)) {
      ids.add(match[1]);
    }
    const hidden = new Set();
    for (const tag of html.matchAll(StubDocument.START_TAG)) {
      const names = tag[1].replace(/"[^"]*"|'[^']*'/g, '""');
      const id = tag[1].match(/\sid="([^"]+)"/);
      if (id && /\shidden(?=[\s=]|$)/.test(names)) {
        hidden.add(id[1]);
      }
    }
    return new StubDocument(ids, hidden, url);
  }

  static cannotSearch(selector) {
    return `The stub cannot search the page for "${selector}". Give the test its matches with `
      + "document.provide(selector, elements), keep references to the elements in the page "
      + "code, or test this in a browser.";
  }

  constructor(knownIds = null, hiddenIds = new Set(), url = "http://localhost:8080/") {
    this.knownIds = knownIds;
    this.hiddenIds = hiddenIds;
    this.elements = new Map();
    this.provided = new Map();
    this.body = new StubElement("body");
    this.activeElement = null;
    this.forms = [];
    this.URL = url;
    this.baseURI = this.URL;
  }

  provide(selector, elements) {
    this.provided.set(selector, elements);
  }

  querySelector(selector) {
    if (this.provided.has(selector)) {
      const found = this.provided.get(selector);
      return found.length ? found[0] : null;
    }
    if (!/^#[\w-]+$/.test(selector)) {
      throw new Error(StubDocument.cannotSearch(selector));
    }
    return this.getElementById(selector.slice(1));
  }

  getElementById(id) {
    if (this.knownIds !== null && !this.knownIds.has(id)) {
      throw new Error(`The page has no element #${id}.`);
    }
    if (!this.elements.has(id)) {
      const element = new StubElement(`#${id}`);
      element.hidden = this.hiddenIds.has(id);
      this.elements.set(id, element);
    }
    return this.elements.get(id);
  }

  querySelectorAll(selector) {
    if (this.provided.has(selector)) {
      return [...this.provided.get(selector)];
    }
    throw new Error(StubDocument.cannotSearch(selector));
  }

  createElement(tag) {
    if (tag === "dialog") {
      return new StubDialog();
    }
    return new StubElement(tag);
  }

  createElementNS(_ns, tag) {
    return new StubElement(tag);
  }

  createTextNode(text) {
    return String(text);
  }

  addEventListener(name, handler) {
    this.body.addEventListener(name, handler);
  }

  snapshot() {
    if (this.knownIds === null) {
      throw new Error("snapshot() needs a document built with StubDocument.fromHtml.");
    }
    const page = {};
    for (const id of this.knownIds) {
      page[id] = StubDocument.describe(this.getElementById(id));
    }
    return page;
  }

  static describe(element) {
    if (!(element instanceof StubElement)) {
      return String(element);
    }
    const children = [];
    for (const child of element.children) {
      children.push(StubDocument.describe(child));
    }
    return {
      tag: element.tag,
      text: element.textContent,
      value: element.value,
      checked: Boolean(element.checked),
      hidden: element.hidden,
      disabled: element.disabled,
      message: element.validationMessage,
      attributes: { ...element.attributes },
      children: children,
    };
  }
}
