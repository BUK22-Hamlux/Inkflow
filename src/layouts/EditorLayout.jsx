import { useState } from "react";
import { PanelRightClose, PanelRightOpen } from "lucide-react";

const MIN_SIDEBAR_WIDTH = 280;
const MAX_SIDEBAR_WIDTH = 600;

const EditorLayout = ({ menuBar, toolbar, sidebar, canvas, statusBar, floatingControl, onCloseSidebar, focusMode = false }) => {
  const [sidebarWidth, setSidebarWidth] = useState(360);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isResizing, setIsResizing] = useState(false);

  const handleResizeStart = (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsResizing(true);
  };

  const handleResize = (event) => {
    if (!isResizing) return;
    setSidebarWidth(Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, window.innerWidth - event.clientX)));
  };

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-app transition-all duration-theme">
      <header className="z-10 h-10 shrink-0 overflow-hidden border-b border-border-toolbar bg-toolbar shadow-toolbar">
        {menuBar}
      </header>

      {!focusMode && (
        <nav className="z-50 min-h-13 shrink-0 overflow-visible border-b border-border-toolbar bg-toolbar">
          {toolbar}
        </nav>
      )}

      <main className="relative flex flex-1 overflow-hidden">
        <section className="flex min-w-0 flex-1 flex-col items-center overflow-y-auto bg-app custom-scrollbar">
          {canvas}
        </section>

        {sidebar && (
          <>
            <button type="button" className="absolute inset-0 z-30 bg-black/20 md:hidden" onClick={onCloseSidebar} aria-label="Close sidebar" />
            <aside
              aria-label="Editor sidebar"
              className={`absolute inset-y-0 right-0 z-40 flex max-w-[90vw] shrink-0 border-l border-border-toolbar bg-sidebar md:relative md:inset-auto md:z-auto md:max-w-none ${isResizing ? "select-none" : ""}`}
              style={{ width: isSidebarCollapsed ? 48 : `min(${sidebarWidth}px, 90vw)` }}
            >
              {isSidebarCollapsed ? (
                <div className="flex h-full w-full flex-col items-center pt-2">
                  <button type="button" onClick={() => setIsSidebarCollapsed(false)} aria-label="Expand sidebar" title="Expand sidebar" className="flex h-9 w-9 items-center justify-center rounded-md text-text-secondary hover:bg-accent-secondary">
                    <PanelRightOpen size={18} aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    aria-label="Resize sidebar"
                    title="Drag to resize sidebar"
                    onPointerDown={handleResizeStart}
                    onPointerMove={handleResize}
                    onPointerUp={() => setIsResizing(false)}
                    onLostPointerCapture={() => setIsResizing(false)}
                    className="absolute inset-y-0 left-0 z-10 hidden w-1 cursor-col-resize touch-none hover:bg-accent-primary/50 md:block"
                  />
                  <div className="min-w-0 flex-1">
                    {sidebar}
                  </div>
                  <button type="button" onClick={() => setIsSidebarCollapsed(true)} aria-label="Collapse sidebar" title="Collapse sidebar" className="absolute right-12 top-2 z-20 hidden h-8 w-8 items-center justify-center rounded-md text-text-secondary hover:bg-accent-secondary md:flex">
                    <PanelRightClose size={17} aria-hidden="true" />
                  </button>
                </>
              )}
            </aside>
          </>
        )}

        {floatingControl && (
          <div className="pointer-events-none absolute bottom-3 left-1/2 z-[60] -translate-x-1/2 [&>*]:pointer-events-auto">
            {floatingControl}
          </div>
        )}
      </main>

      <footer className="z-50 h-8 shrink-0 overflow-hidden border-t border-border-toolbar bg-toolbar">
        {statusBar}
      </footer>
    </div>
  );
};

export default EditorLayout;
