import { render } from "preact";
import { createGroupRepository } from "./storage/groups";
import { App } from "./ui/App";
import "./ui/styles.css";

const root = document.getElementById("app");

if (!root) {
  throw new Error("App root element is missing.");
}

const repository = createGroupRepository(indexedDB);
render(<App repository={repository} />, root);
