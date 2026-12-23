// An error box waits for a click, so tests that expect one print it instead.
require("electron").dialog.showErrorBox = (title, detail) => console.error(`${title}: ${detail}`);
