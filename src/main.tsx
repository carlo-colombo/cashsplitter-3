import { render } from "preact";
import { App } from "./ui/App";
import "./ui/styles.css";

const root = document.getElementById("app");

if (!root) {
  throw new Error("App root element is missing.");
}

render(<App />, root);
