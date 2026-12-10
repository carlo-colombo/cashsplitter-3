import { render } from "preact";
import type { ModelContextRegistrar } from "./application/webmcp";
import { createShareInbox } from "./pwa/share-inbox";
import { createGroupRepository } from "./storage/groups";
import { App } from "./ui/App";
import "./ui/styles.css";

const root = document.getElementById("app");

if (!root) {
  throw new Error("App root element is missing.");
}

const repository = createGroupRepository(indexedDB);
const shareInbox = createShareInbox(indexedDB);
const modelContext: ModelContextRegistrar | undefined =
  "modelContext" in document ? document.modelContext : undefined;
render(
  <App
    repository={repository}
    shareInbox={shareInbox}
    modelContext={modelContext}
  />,
  root,
);
