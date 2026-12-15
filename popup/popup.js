const toggle = document.getElementById('language-toggle');
const pageStatus = document.getElementById('page-status');
const collectButton = document.getElementById('collect-button');
const collectStatus = document.getElementById('collect-status');
const collectPreview = document.getElementById('collect-preview');

let activeTabId = null;

async function getActiveTab() {
  try {
    const tabs = await browser.tabs.query({ active: true, currentWindow: true });
    return tabs[0] || null;
  } catch {
    return null;
  }
}

async function sendToTab(message) {
  if (activeTabId === null) return null;
  try {
    return await browser.tabs.sendMessage(activeTabId, message);
  } catch {
    return null;
  }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    area.remove();
    return copied;
  }
}

function updateStatus(status) {
  if (!status) {
    pageStatus.textContent = 'Open https://3d.hunyuan.tencent.com/studio/ to use the translator.';
    toggle.disabled = true;
    collectButton.disabled = true;
    return;
  }
  toggle.disabled = false;
  collectButton.disabled = !status.ready;
  if (!status.ready) {
    pageStatus.textContent = 'Loading dictionary…';
    return;
  }
  pageStatus.textContent = status.language === 'en'
    ? 'Active: English interface'
    : 'Active: original Chinese interface';
}

async function refreshStatus() {
  const status = await sendToTab({ type: 'get-status' });
  updateStatus(status);
}

async function init() {
  try {
    const stored = await browser.storage.local.get({ language: 'en' });
    toggle.checked = stored.language !== 'zh';
  } catch {
    toggle.checked = true;
  }
  const tab = await getActiveTab();
  activeTabId = tab ? tab.id : null;
  await refreshStatus();
}

toggle.addEventListener('change', async () => {
  const language = toggle.checked ? 'en' : 'zh';
  try {
    await browser.storage.local.set({ language });
  } catch {
    pageStatus.textContent = 'Could not save the language preference.';
    return;
  }
  await refreshStatus();
});

collectButton.addEventListener('click', async () => {
  collectButton.disabled = true;
  collectStatus.textContent = 'Collecting untranslated strings…';
  collectPreview.hidden = true;
  const response = await sendToTab({ type: 'collect-untranslated' });
  if (!response) {
    collectButton.disabled = false;
    collectStatus.textContent = 'Open the Hunyuan 3D Studio page and try again.';
    return;
  }
  if (!response.ready) {
    collectButton.disabled = false;
    collectStatus.textContent = 'Dictionary is still loading. Try again in a moment.';
    return;
  }
  const strings = response.strings || [];
  collectButton.disabled = false;
  if (strings.length === 0) {
    collectStatus.textContent = 'No untranslated Chinese strings found.';
    return;
  }
  const copied = await copyText(strings.join('\n'));
  collectStatus.textContent = copied
    ? `Copied ${strings.length} string${strings.length === 1 ? '' : 's'} to the clipboard.`
    : `Found ${strings.length} string${strings.length === 1 ? '' : 's'}, but copying failed.`;
  collectPreview.hidden = false;
  const preview = strings.slice(0, 12).join('\n');
  collectPreview.textContent = strings.length > 12
    ? `${preview}\n… +${strings.length - 12} more`
    : preview;
});

init();
