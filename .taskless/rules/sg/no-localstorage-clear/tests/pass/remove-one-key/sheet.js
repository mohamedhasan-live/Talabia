const STASH_KEY = 'kayo.sheet.stash';

function dropStashedDraft() {
  localStorage.removeItem(STASH_KEY);
}

function stashDraft(text) {
  localStorage.setItem(STASH_KEY, text);
}

export { dropStashedDraft, stashDraft };