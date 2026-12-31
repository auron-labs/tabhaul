/* global logger */
import { ChevronRight } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";

import {
  Actions,
  CheckboxField,
  Empty,
  Section,
  SelectField,
  TextField,
} from "../components";
import { ext } from "../lib/ext";
import { useOptions, useStorageChange } from "../options-context";

// Browser-owned roots that cannot be removed.
const PROTECTED_IDS = new Set(["0", "1", "2", "3"]);

const messageOf = (error) => error?.message || String(error);

const Editor = ({ node, onCancel, onSave }) => {
  const isFolder = node.children !== undefined;
  const [title, setTitle] = useState(node.title || "");
  const [url, setUrl] = useState(node.url || "");

  return (
    <div
      ref={(element) =>
        element?.scrollIntoView({ behavior: "smooth", block: "nearest" })
      }
      className="my-2 flex max-w-xl flex-col gap-3 rounded-lg border p-3"
    >
      <TextField label="Title" value={title} onValueChange={setTitle} />
      {isFolder ? null : (
        <TextField label="URL" type="url" value={url} onValueChange={setUrl} />
      )}
      <Actions>
        <Button
          size="sm"
          onClick={() => onSave(isFolder ? { title } : { title, url })}
        >
          Save
        </Button>
        <Button size="sm" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </Actions>
    </div>
  );
};

const NodeAction = ({ children, onClick }) => (
  <Button variant="ghost" size="xs" onClick={onClick}>
    {children}
  </Button>
);

const BookmarkNode = ({ actions, depth, editingId, node }) => {
  const editor =
    editingId === node.id ? (
      <Editor
        node={node}
        onCancel={actions.cancelEdit}
        onSave={(changes) => actions.save(node.id, changes)}
      />
    ) : null;

  if (node.children === undefined) {
    const isSeparator = !node.url;

    return (
      <li>
        <div className="flex min-w-0 items-center gap-2 pl-6 text-sm">
          <span className="shrink-0">
            {isSeparator ? "— separator —" : node.title || "(no title)"}
          </span>
          {isSeparator ? null : (
            <>
              <a
                className="text-muted-foreground min-w-0 truncate hover:underline"
                href={node.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {node.url}
              </a>
              <span className="ml-auto flex shrink-0">
                <NodeAction onClick={() => actions.edit(node.id)}>
                  Edit
                </NodeAction>
                <NodeAction onClick={() => actions.remove(node)}>
                  Delete
                </NodeAction>
              </span>
            </>
          )}
        </div>
        {editor}
      </li>
    );
  }

  return (
    <li>
      <Collapsible defaultOpen={depth < 2}>
        <div className="flex items-center gap-2 text-sm">
          <CollapsibleTrigger className="group flex items-center gap-2 py-1 font-medium">
            <ChevronRight className="size-4 transition-transform group-data-[state=open]:rotate-90" />
            {node.title || "(folder)"}
          </CollapsibleTrigger>
          <span className="ml-auto flex shrink-0">
            <NodeAction onClick={() => actions.create(node.id, "about:blank")}>
              Add bookmark
            </NodeAction>
            <NodeAction onClick={() => actions.create(node.id)}>
              Add folder
            </NodeAction>
            <NodeAction onClick={() => actions.edit(node.id)}>
              Rename
            </NodeAction>
            {PROTECTED_IDS.has(String(node.id)) ? null : (
              <NodeAction onClick={() => actions.remove(node)}>
                Delete
              </NodeAction>
            )}
          </span>
        </div>
        {editor}
        <CollapsibleContent>
          <ul className="border-l pl-3">
            {node.children.map((child) => (
              <BookmarkNode
                key={child.id}
                actions={actions}
                depth={depth + 1}
                editingId={editingId}
                node={child}
              />
            ))}
          </ul>
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
};

const BookmarkTree = ({ active, syncState }) => {
  const { confirm, notify } = useOptions();
  const [tree, setTree] = useState({ loading: true });
  const [editingId, setEditingId] = useState(null);

  const reload = useCallback(async () => {
    try {
      const [root] = await ext.bookmarks.getTree();
      setTree({ nodes: root?.children || [] });
    } catch (error) {
      logger.warn("Could not read bookmarks:", error);
      setTree({ error: messageOf(error) });
    }
  }, []);

  useEffect(() => {
    if (active) {
      void reload();
    }
  }, [active, reload, syncState]);

  const run = async (change) => {
    try {
      await change();
      await reload();
    } catch (error) {
      logger.warn("Bookmark change failed:", error);
      notify(messageOf(error));
    }
  };

  const actions = {
    cancelEdit: () => setEditingId(null),
    create: (parentId, url) =>
      run(() =>
        ext.bookmarks.create({
          parentId: String(parentId),
          title: url ? "New bookmark" : "New folder",
          url,
        })
      ),
    edit: setEditingId,
    remove: (node) => {
      const isFolder = node.children !== undefined;

      confirm({
        body: isFolder
          ? "Delete this folder and everything inside?"
          : "Delete this bookmark?",
        confirmLabel: "Delete",
        onConfirm: () =>
          run(() =>
            isFolder
              ? ext.bookmarks.removeTree(String(node.id))
              : ext.bookmarks.remove(String(node.id))
          ),
        title: isFolder ? "Delete folder?" : "Delete bookmark?",
      });
    },
    save: (id, changes) =>
      run(async () => {
        await ext.bookmarks.update(String(id), changes);
        setEditingId(null);
      }),
  };

  if (tree.loading) {
    return <Empty>Loading bookmarks…</Empty>;
  }

  if (tree.error) {
    return <p role="alert">Could not read bookmarks: {tree.error}</p>;
  }

  if (tree.nodes.length === 0) {
    return (
      <Empty>No bookmarks yet. Use the toolbar to add folders and pages.</Empty>
    );
  }

  return (
    <>
      <Actions>
        <Button variant="outline" onClick={reload}>
          Refresh tree
        </Button>
      </Actions>
      <ul aria-label="Local bookmarks" className="overflow-x-auto">
        {tree.nodes.map((node) => (
          <BookmarkNode
            key={node.id}
            actions={actions}
            depth={0}
            editingId={editingId}
            node={node}
          />
        ))}
      </ul>
    </>
  );
};

export const BookmarksTab = ({ active }) => {
  const { config, notify, saveConfiguration, storage } = useOptions();
  const [syncState, setSyncState] = useState(null);
  const [open, setOpen] = useState(true);

  const reload = useCallback(async () => {
    const next = await storage.getBookmarkSyncState();
    setSyncState(next);

    if (next.pendingConflict) {
      setOpen(true);
    }
  }, [storage]);

  useEffect(() => {
    if (active) {
      void reload();
    }
  }, [active, reload]);

  useStorageChange((changes) => {
    if (changes.bookmarkSyncState && active) {
      void reload();
    }
  });

  const settings = {
    bookmarkAutoResolution: config.bookmarkAutoResolution || "server_wins",
    bookmarkConflictAction: config.bookmarkConflictAction || "prompt",
    bookmarkDeletePolicy: config.bookmarkDeletePolicy || "match_server",
    bookmarkSyncDirection: config.bookmarkSyncDirection || "bidirectional",
    bookmarkSyncEnabled: config.bookmarkSyncEnabled !== false,
  };

  const bind = (name) => ({
    onValueChange: (value) => saveConfiguration({ ...settings, [name]: value }),
    value: settings[name],
  });

  const syncNow = async () => {
    try {
      await ext.runtime.sendMessage({ type: "BOOKMARK_SYNC_NOW" });
      notify("Bookmark sync requested");
      await reload();
    } catch (error) {
      notify(`Bookmark sync failed: ${messageOf(error)}`);
    }
  };

  const resolve = async (choice) => {
    try {
      const response = await ext.runtime.sendMessage({
        choice,
        type: "BOOKMARK_RESOLVE_CONFLICT",
      });

      notify(
        response?.success
          ? "Conflict resolved"
          : response?.error || "Could not resolve"
      );
      await reload();
    } catch (error) {
      notify(messageOf(error));
    }
  };

  const statusLine = syncState
    ? [
        `Server v${syncState.lastServerVersion ?? 0}`,
        syncState.localDirty && "local changes pending",
        syncState.lastError && `last: ${syncState.lastError}`,
      ]
        .filter(Boolean)
        .join(" · ")
    : "—";

  const hasApi = Boolean(ext.bookmarks?.getTree);

  return (
    <>
      <Section
        title="Bookmark sync"
        description="Full tree sync with optimistic versioning on the server. IDs are portable (UUID) so the same data can be applied in Chrome and Firefox. Conflicts can be auto-resolved in settings, or you can choose on each 409."
      >
        <Collapsible open={open} onOpenChange={setOpen}>
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" className="group">
              <ChevronRight className="transition-transform group-data-[state=open]:rotate-90" />
              Bookmark sync settings
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-4 pt-3">
            <CheckboxField
              label="Enable bookmark sync"
              checked={settings.bookmarkSyncEnabled}
              onCheckedChange={bind("bookmarkSyncEnabled").onValueChange}
            />
            <SelectField
              label="Direction"
              options={[
                ["bidirectional", "Both ways (push + pull on schedule)"],
                ["upload_only", "Upload only (this browser to server)"],
                ["download_only", "Download only (server to this browser)"],
              ]}
              {...bind("bookmarkSyncDirection")}
            />
            <SelectField
              label="On version conflict (another device changed bookmarks)"
              options={[
                ["prompt", "Ask in this page (notification when pending)"],
                ["use_server", "Use server copy"],
                ["use_local", "Use this browser's copy (overwrite server)"],
                ["auto_prefer", "Use auto pick below (no prompt)"],
              ]}
              {...bind("bookmarkConflictAction")}
            />
            <SelectField
              label="If auto (no prompt)"
              options={[
                ["server_wins", "Prefer server"],
                ["local_wins", "Prefer this browser"],
              ]}
              {...bind("bookmarkAutoResolution")}
            />
            <SelectField
              label="After pull, bookmarks missing from the server"
              options={[
                ["match_server", "Remove locally to match server"],
                [
                  "keep_local",
                  "Keep local extras (and re-upload on next push)",
                ],
              ]}
              {...bind("bookmarkDeletePolicy")}
            />
            <Actions>
              <Button onClick={syncNow}>Sync bookmarks now</Button>
              <span className="text-muted-foreground text-sm">
                {statusLine}
              </span>
            </Actions>
            {syncState?.pendingConflict ? (
              <div className="border-destructive flex flex-col gap-2 rounded-lg border p-3">
                <h3 className="font-medium">Pending conflict</h3>
                <p className="text-sm">
                  Server is at version{" "}
                  {syncState.pendingConflict.server_version}. Choose which copy
                  to keep.
                </p>
                <Actions>
                  <Button onClick={() => resolve("use_server")}>
                    Use server
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => resolve("use_local")}
                  >
                    Use this browser
                  </Button>
                </Actions>
              </div>
            ) : null}
          </CollapsibleContent>
        </Collapsible>
      </Section>

      {settings.bookmarkSyncEnabled ? (
        <Section
          title="Local bookmarks"
          description="Browse and edit the same folder tree your browser uses. Edits are written with the native bookmarks API; when upload or bidirectional sync is on, changes are picked up for the next push."
        >
          {hasApi ? (
            <BookmarkTree active={active} syncState={syncState} />
          ) : (
            <p role="status">
              Bookmarks are not available in this browser build (bookmark
              permission or API missing).
            </p>
          )}
        </Section>
      ) : null}
    </>
  );
};
