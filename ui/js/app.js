import { connect, load, publishSelection } from './api.js';
import { toast } from './dom.js';
import { on } from './store.js';
import { initStage } from './canvas/stage.js';
import { initTools } from './canvas/tools.js';
import { initThread } from './canvas/thread.js';
import { initCompare } from './canvas/compare.js';
import { initCapture } from './canvas/capture.js';
import { initDraw } from './canvas/draw.js';
import { initGrid } from './canvas/grid.js';
import { initMinimap } from './canvas/minimap.js';
import { initShapes } from './canvas/shapes.js';
import { initWidths } from './canvas/widths.js';
import { initPreview } from './canvas/preview.js';
import { initKeys } from './keys.js';
import { initRight } from './panels/right.js';
import { initSidebar } from './panels/sidebar.js';
import { initTokens } from './panels/tokens/model.js';
import { initToolbar } from './panels/toolbar.js';
import { initPanelResize } from './panels/resize.js';
import { initTabs } from './panels/tabs.js';
import { initTips } from './tips.js';
import { CLOUD } from './cloud.js';
import { initPresence } from './collab/presence.js';
import { initShare } from './collab/share.js';
import { initTasks } from './agent/tasks.js';
import { initAsk } from './agent/ask.js';
import { initLive } from './agent/live.js';
import { initAgents } from './agent/details.js';

/** Starts the canvas: wire the modules, load the project, then follow its files. */
initStage(document.getElementById('stage'), document.getElementById('world'));
initTools();
initThread();
initCompare();
initDraw();
initShapes();
initGrid();
initMinimap();
initWidths();
initCapture();
initPreview();
initToolbar();
initPanelResize();
if (!CLOUD) initTabs();
initSidebar();
initTokens();
initRight();
initKeys();
initTips();
initPresence(document.getElementById('stage'));
initShare();
initTasks();
initAsk();
initLive();
initAgents();
on('sel', publishSelection);

// The Mac app drags its window by the toolbar too, since the title bar is hidden.
document.getElementById('bar').addEventListener('mousedown', (e) => {
  if (e.button === 0 && !e.target.closest('button, input, .seg')) window.webkit?.messageHandlers?.taste?.postMessage(e.detail === 2 ? 'zoom' : 'drag');
});

load()
  .then(connect)
  .catch((e) => toast(`Taste could not load this project: ${e.message}`, { error: true }));
