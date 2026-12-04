export class StubElement {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.attributes = {};
    this.handlers = {};
    this.dataset = {};
    this.style = {};
    this.className = "";
    this.textContent = "";
    this.innerHTML = "";
    this.value = "";
    this.hidden = false;
    this.disabled = false;
    this.required = false;
    this.validationMessage = "";
    this.elements = {};
    this.provided = new Map();
    const self = this;
    this.classList = {
      _set: new Set(),
      add(...cls) {
        for (const c of cls) this._set.add(c);
        self.className = [...this._set].join(" ");
      },
      remove(...cls) {
        for (const c of cls) this._set.delete(c);
        self.className = [...this._set].join(" ");
      },
      toggle(c, force) {
        if (force === true) {
          this._set.add(c);
          self.className = [...this._set].join(" ");
          return true;
        }
        if (force === false) {
          this._set.delete(c);
          self.className = [...this._set].join(" ");
          return false;
        }
        if (this._set.has(c)) {
          this._set.delete(c);
          self.className = [...this._set].join(" ");
          return false;
        }
        this._set.add(c);
        self.className = [...this._set].join(" ");
        return true;
      },
      contains(c) {
        return this._set.has(c) || self.className.split(/\s+/).includes(c);
      },
    };
  }

  provide(selector, elements) {
    this.provided.set(selector, elements);
  }

  append(...nodes) {
    for (const node of nodes) {
      this.children.push(node);
    }
  }

  appendChild(node) {
    this.children.push(node);
    return node;
  }

  prepend(...nodes) {
    this.children.unshift(...nodes);
  }

  replaceChildren(...nodes) {
    this.children = nodes;
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }

  getAttribute(name) {
    return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null;
  }

  removeAttribute(name) {
    delete this.attributes[name];
  }

  addEventListener(name, handler) {
    if (!this.handlers[name]) {
      this.handlers[name] = [];
    }
    this.handlers[name].push(handler);
  }

  dispatch(name, event = {}) {
    const handlers = this.handlers[name] || [];
    if (!event.preventDefault) {
      event.preventDefault = StubElement.ignore;
    }
    if (!event.target) {
      event.target = this;
    }
    if (!event.currentTarget) {
      event.currentTarget = this;
    }
    for (const handler of handlers) {
      handler(event);
    }
    return handlers.length;
  }

  static ignore() {}

  setCustomValidity(message) {
    this.validationMessage = message;
  }

  reportValidity() {
    for (const element of Object.values(this.elements)) {
      if (element.validationMessage || (element.required && !element.value)) {
        return false;
      }
    }
    return !this.validationMessage;
  }

  querySelectorAll(tag) {
    if (this.provided.has(tag)) {
      return [...this.provided.get(tag)];
    }
    const ticked = /^([a-z][a-z0-9-]*):checked$/i.exec(tag);
    if (ticked) {
      const found = [];
      for (const element of this.querySelectorAll(ticked[1])) {
        if (element.checked) {
          found.push(element);
        }
      }
      return found;
    }
    if (!/^[a-z][a-z0-9-]*$/i.test(tag)) {
      throw new Error(`The stub matches tag names only, not "${tag}". Give the test its matches with element.provide(selector, elements), keep references to the elements, or test this in a browser.`);
    }
    const found = [];
    for (const child of this.children) {
      if (child instanceof StubElement) {
        if (child.tag === tag) {
          found.push(child);
        }
        found.push(...child.querySelectorAll(tag));
      }
    }
    return found;
  }

  querySelector(tag) {
    const found = this.querySelectorAll(tag);
    return found.length ? found[0] : null;
  }

  contains(node) {
    if (node === this) {
      return true;
    }
    for (const child of this.children) {
      if (child instanceof StubElement && child.contains(node)) {
        return true;
      }
    }
    return false;
  }

  insertRow() {
    const row = new StubElement("tr");
    this.children.push(row);
    return row;
  }

  insertCell() {
    const cell = new StubElement("td");
    this.children.push(cell);
    return cell;
  }

  remove() {
    this.removed = true;
  }

  focus() {
    this.focused = true;
  }

  scrollIntoView() {}

  reset() {
    const elements = Object.values(this.elements);
    if (elements.length === 0) {
      throw new Error(`The stub form ${this.tag} has no recorded elements, so reset() would clear nothing. Fill form.elements in the test setup.`);
    }
    for (const element of elements) {
      if (element.type === "checkbox" || element.type === "radio") {
        element.checked = Boolean(element.defaultChecked);
      } else {
        element.value = element.defaultValue === undefined ? "" : element.defaultValue;
      }
    }
  }
}
