import { isRstDocument } from '../storage/documentFormat';
import { isTauriRuntime } from './platformCapabilities';

export type OpenedMarkdownFile = {
  title: string;
  content: string;
  path?: string;
};

type OpenMarkdownPathsResult = {
  files: OpenedMarkdownFile[];
  errors: string[];
};

export type SavedMarkdownFile = {
  path?: string;
  title?: string;
};

export type EmbeddedFileKind = 'file' | 'image';

export type PickedEmbeddedFile = {
  title: string;
  path: string;
  type?: string;
};

const imageExtensions = ['avif', 'bmp', 'gif', 'jpg', 'jpeg', 'png', 'svg', 'webp'];
const textDocumentExtensions = ['md', 'markdown', 'rst', 'txt', 'text'];

function titleFromPath(path: string) {
  return path.split(/[\\/]/).pop() || 'Untitled.md';
}

function isMarkdownTitle(title: string) {
  return /\.(md|markdown)$/i.test(title);
}

function isTextDocumentTitle(title: string) {
  return new RegExp(`\\.(${textDocumentExtensions.join('|')})$`, 'i').test(title);
}

function isImageTitle(title: string) {
  return new RegExp(`\\.(${imageExtensions.join('|')})$`, 'i').test(title);
}

function ensureMarkdownExtension(title: string) {
  return /\.(md|markdown)$/i.test(title) ? title : `${title}.md`;
}

function ensureTextDocumentExtension(title: string) {
  return isTextDocumentTitle(title) ? title : ensureMarkdownExtension(title);
}

function ensureMarkdownPath(path: string) {
  return isMarkdownTitle(path) ? path : `${path}.md`;
}

function ensureTextDocumentPath(path: string) {
  return isTextDocumentTitle(path) ? path : ensureMarkdownPath(path);
}

async function writeMarkdownFile(path: string, content: string): Promise<SavedMarkdownFile> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<SavedMarkdownFile>('save_markdown_path', {
    path: ensureTextDocumentPath(path),
    content,
  });
}

function downloadMarkdown(content: string, title: string) {
  const type = isRstDocument(title) ? 'text/prs.fallenstein.rst' : 'text/markdown';
  const blob = new Blob([content], { type: type + ';charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = ensureTextDocumentExtension(title);
  anchor.click();
  URL.revokeObjectURL(url);
}

function fileToOpenedMarkdown(file: File): Promise<OpenedMarkdownFile | null> {
  if (!isTextDocumentTitle(file.name) && file.type !== 'text/plain') {
    return Promise.resolve(null);
  }

  return file.text().then((content) => ({
    title: file.name,
    content,
  }));
}

function openWithBrowserPicker(): Promise<OpenedMarkdownFile[]> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = '.md,.markdown,.rst,.txt,.text,text/markdown,text/prs.fallenstein.rst,text/plain';
    input.addEventListener('cancel', () => resolve([]), { once: true });

    input.addEventListener('change', async () => {
      const files = input.files;
      if (!files?.length) {
        resolve([]);
        return;
      }

      try {
        resolve(await openMarkdownFilesFromBrowserFiles(files));
      } catch (error) {
        reject(error);
      }
    });

    input.click();
  });
}

function pickBrowserFilesForEmbedding(kind: EmbeddedFileKind): Promise<PickedEmbeddedFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.addEventListener('cancel', () => resolve([]), { once: true });
    if (kind === 'image') {
      input.accept = imageExtensions.map((extension) => `.${extension}`).join(',');
    }

    input.addEventListener('change', () => {
      const files = input.files;
      resolve(files ? embeddedFilesFromBrowserFiles(files, kind) : []);
    });

    input.click();
  });
}

function embeddedFilesFromPaths(
  paths: string[],
  kind: EmbeddedFileKind,
  skipTextDocuments: boolean,
): PickedEmbeddedFile[] {
  return paths
    .filter((path) => !skipTextDocuments || !isTextDocumentTitle(path))
    .filter((path) => kind === 'file' || isImageTitle(path))
    .map((path) => ({
      title: titleFromPath(path),
      path,
    }));
}

export async function openMarkdownFile(): Promise<OpenedMarkdownFile | null> {
  const files = await openMarkdownFiles();
  return files[0] ?? null;
}

export async function openMarkdownFiles(): Promise<OpenedMarkdownFile[]> {
  if (!isTauriRuntime()) {
    return openWithBrowserPicker();
  }

  const { open } = await import('@tauri-apps/plugin-dialog');
  const selected = await open({
    multiple: true,
    filters: [{ name: 'Markdown, reStructuredText and text', extensions: textDocumentExtensions }],
  });

  if (!selected) {
    return [];
  }

  const paths = Array.isArray(selected) ? selected : [selected];
  return openMarkdownFilesAtPaths(paths);
}

export async function saveMarkdownFile(
  path: string | undefined,
  content: string,
  title: string,
): Promise<SavedMarkdownFile | null> {
  if (!isTauriRuntime()) {
    downloadMarkdown(content, title);
    return { title: ensureTextDocumentExtension(title) };
  }

  if (!path) {
    return saveMarkdownFileAs(content, title);
  }

  return writeMarkdownFile(path, content);
}

export async function saveMarkdownFileAs(
  content: string,
  title: string,
): Promise<SavedMarkdownFile | null> {
  if (!isTauriRuntime()) {
    downloadMarkdown(content, title);
    return { title: ensureTextDocumentExtension(title) };
  }

  const { save } = await import('@tauri-apps/plugin-dialog');
  const path = await save({
    defaultPath: ensureTextDocumentExtension(title),
    filters: [{ name: 'Markdown, reStructuredText and text', extensions: textDocumentExtensions }],
  });

  if (!path) {
    return null;
  }

  return writeMarkdownFile(path, content);
}

export async function openMarkdownFilesFromBrowserFiles(
  files: FileList | File[],
): Promise<OpenedMarkdownFile[]> {
  const openedFiles = await Promise.all(Array.from(files).map(fileToOpenedMarkdown));
  return openedFiles.filter((file): file is OpenedMarkdownFile => Boolean(file));
}

export function embeddedFilesFromBrowserFiles(
  files: FileList | File[],
  kind: EmbeddedFileKind = 'file',
  skipTextDocuments = false,
): PickedEmbeddedFile[] {
  return Array.from(files)
    .filter((file) => !skipTextDocuments || !isTextDocumentTitle(file.name))
    .filter((file) => kind === 'file' || file.type.startsWith('image/') || isImageTitle(file.name))
    .map((file) => ({
      title: file.name,
      path: file.name,
      type: file.type || undefined,
    }));
}

export async function pickEmbeddedFiles(kind: EmbeddedFileKind): Promise<PickedEmbeddedFile[]> {
  if (!isTauriRuntime()) {
    return pickBrowserFilesForEmbedding(kind);
  }

  const { open } = await import('@tauri-apps/plugin-dialog');
  const selected = await open({
    multiple: true,
    ...(kind === 'image'
      ? { filters: [{ name: 'Images', extensions: imageExtensions }] }
      : {}),
  });

  if (!selected) {
    return [];
  }

  const paths = Array.isArray(selected) ? selected : [selected];
  return embeddedFilesFromPaths(paths, kind, false);
}

export async function openMarkdownFilesAtPaths(paths: string[]): Promise<OpenedMarkdownFile[]> {
  if (!isTauriRuntime()) {
    return [];
  }

  const markdownPaths = paths.filter(isTextDocumentTitle);
  if (markdownPaths.length === 0) {
    return [];
  }

  const { invoke } = await import('@tauri-apps/api/core');
  const result = await invoke<OpenMarkdownPathsResult>('open_markdown_paths', {
    paths: markdownPaths,
  });

  if (result.errors.length > 0) {
    const message = result.errors.join('\n');
    if (result.files.length === 0) {
      throw new Error(message);
    }
    console.warn(message);
  }

  return result.files;
}

export async function allowAssetPaths(paths: string[]): Promise<void> {
  if (!isTauriRuntime() || paths.length === 0) {
    return;
  }

  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('allow_asset_paths', { paths });
}

export async function getInitialMarkdownOpenFiles(): Promise<OpenedMarkdownFile[]> {
  if (!isTauriRuntime()) {
    return [];
  }

  const { invoke } = await import('@tauri-apps/api/core');
  const paths = await invoke<string[]>('initial_open_paths');
  return openMarkdownFilesAtPaths(paths);
}

export async function listenForMarkdownOpenRequests(
  onOpen: (files: OpenedMarkdownFile[]) => void,
  onError?: (error: Error) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => undefined;
  }

  const [{ listen }, { getCurrentWindow }] = await Promise.all([
    import('@tauri-apps/api/event'),
    import('@tauri-apps/api/window'),
  ]);

  const openPaths = async (paths: string[]) => {
    try {
      const files = await openMarkdownFilesAtPaths(paths);
      if (files.length > 0) {
        onOpen(files);
      }
    } catch (error) {
      onError?.(error instanceof Error ? error : new Error('Unable to open this file.'));
    }
  };

  const unlistenOpen = await listen<string[]>('markitty://open-files', (event) => {
    void openPaths(event.payload);
  });
  const unlistenDrop = await getCurrentWindow().onDragDropEvent(async (event) => {
    if (event.payload.type !== 'drop') {
      return;
    }

    await openPaths(event.payload.paths);
  });

  return () => {
    unlistenOpen();
    unlistenDrop();
  };
}

export async function listenForEmbeddedFileDropRequests(
  onDrop: (files: PickedEmbeddedFile[]) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => undefined;
  }

  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  const unlistenDrop = await getCurrentWindow().onDragDropEvent((event) => {
    if (event.payload.type !== 'drop') {
      return;
    }

    const files = embeddedFilesFromPaths(event.payload.paths, 'file', true);
    if (files.length > 0) {
      onDrop(files);
    }
  });

  return unlistenDrop;
}
