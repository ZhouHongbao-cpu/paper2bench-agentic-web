import { StubElement } from "./stub_element.mjs";

export class StubDialog extends StubElement {
  constructor() {
    super("dialog");
    this.open = false;
    this.returnValue = "";
    this.removed = false;
  }

  showModal() {
    this.open = true;
  }

  close(value) {
    if (value !== undefined) {
      this.returnValue = value;
    }
    this.open = false;
    this.dispatch("close");
  }

  pressEscape() {
    const event = { defaultPrevented: false };
    event.preventDefault = StubDialog.prevent.bind(null, event);
    this.dispatch("cancel", event);
    if (this.open && !event.defaultPrevented) {
      this.close();
    }
  }

  static prevent(event) {
    event.defaultPrevented = true;
  }

  remove() {
    this.removed = true;
  }
}
