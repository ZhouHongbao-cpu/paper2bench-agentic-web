import { StubElement } from "./stub_element.mjs";

export class StubOption extends StubElement {
  constructor(text, value) {
    super("option");
    this.textContent = text;
    this.value = value;
  }
}
