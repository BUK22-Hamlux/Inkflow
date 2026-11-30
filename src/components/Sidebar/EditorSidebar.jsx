import { X } from "lucide-react";
import AiAssistantPanel from "./AiAssistantPanel";
import DocumentSettings from "./DocumentSettings";

const EditorSidebar = ({ editor, activeTab = "assistant", onTabChange, onClose }) => {
  const setActiveTab = onTabChange || (() => {});
  const handleTabKeyDown = (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const nextTab = activeTab === "assistant" ? "page" : "assistant";
    setActiveTab(nextTab);
    document.getElementById(nextTab === "assistant" ? "sidebar-ai-tab" : "sidebar-page-tab")?.focus();
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar">
      <div className="flex items-center justify-between border-b border-border-toolbar px-3 py-2">
        <div className="flex gap-1" role="tablist" aria-label="Sidebar sections" onKeyDown={handleTabKeyDown}>
          <button
            type="button"
            id="sidebar-ai-tab"
            role="tab"
            aria-selected={activeTab === "assistant"}
            aria-controls="sidebar-ai-panel"
            tabIndex={activeTab === "assistant" ? 0 : -1}
            onClick={() => setActiveTab("assistant")}
            className={`min-h-9 rounded-md px-2 text-xs font-medium ${activeTab === "assistant" ? "bg-accent-secondary text-accent-primary" : "text-text-secondary hover:bg-accent-secondary"}`}
          >
            AI assistant
          </button>
          <button
            type="button"
            id="sidebar-page-tab"
            role="tab"
            aria-selected={activeTab === "page"}
            aria-controls="sidebar-page-panel"
            tabIndex={activeTab === "page" ? 0 : -1}
            onClick={() => setActiveTab("page")}
            className={`min-h-9 rounded-md px-2 text-xs font-medium ${activeTab === "page" ? "bg-accent-secondary text-accent-primary" : "text-text-secondary hover:bg-accent-secondary"}`}
          >
            Page setup
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sidebar"
          className="flex h-8 w-8 items-center justify-center rounded-md text-text-secondary hover:bg-accent-secondary"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      {activeTab === "assistant" ? (
        <div id="sidebar-ai-panel" role="tabpanel" aria-labelledby="sidebar-ai-tab" className="flex min-h-0 flex-1 flex-col">
          <AiAssistantPanel editor={editor} />
        </div>
      ) : (
        <div id="sidebar-page-panel" role="tabpanel" aria-labelledby="sidebar-page-tab" className="min-h-0 flex-1">
          <DocumentSettings />
        </div>
      )}
    </div>
  );
};

export default EditorSidebar;
