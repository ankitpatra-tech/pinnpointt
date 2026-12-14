/**
 * Extracts all files from a DragEvent DataTransfer, recursively traversing
 * dropped directories via FileSystemEntry (`webkitGetAsEntry`) when supported.
 */

interface FileSystemEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
}

interface FileSystemFileEntryLike extends FileSystemEntryLike {
  file(success: (file: File) => void, error?: (err: unknown) => void): void;
}

interface FileSystemDirectoryReaderLike {
  readEntries(
    success: (entries: FileSystemEntryLike[]) => void,
    error?: (err: unknown) => void,
  ): void;
}

interface FileSystemDirectoryEntryLike extends FileSystemEntryLike {
  createReader(): FileSystemDirectoryReaderLike;
}

function readEntryFile(entry: FileSystemFileEntryLike): Promise<File | null> {
  return new Promise((resolve) => {
    entry.file(
      (file) => resolve(file),
      () => resolve(null),
    );
  });
}

function readAllDirectoryEntries(
  reader: FileSystemDirectoryReaderLike,
): Promise<FileSystemEntryLike[]> {
  return new Promise((resolve) => {
    const collected: FileSystemEntryLike[] = [];
    const readNextBatch = () => {
      reader.readEntries(
        (batch) => {
          if (batch.length === 0) {
            resolve(collected);
          } else {
            collected.push(...batch);
            readNextBatch();
          }
        },
        () => resolve(collected),
      );
    };
    readNextBatch();
  });
}

async function traverseEntry(entry: FileSystemEntryLike, out: File[]): Promise<void> {
  if (entry.isFile) {
    const file = await readEntryFile(entry as FileSystemFileEntryLike);
    if (file) out.push(file);
    return;
  }
  if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntryLike).createReader();
    const children = await readAllDirectoryEntries(reader);
    for (const child of children) {
      await traverseEntry(child, out);
    }
  }
}

export async function extractFilesFromDataTransfer(
  dataTransfer: DataTransfer | null | undefined,
): Promise<File[]> {
  if (!dataTransfer) return [];

  // Capture entries synchronously before the browser clears DataTransferItemList across awaits.
  const entries: FileSystemEntryLike[] = [];
  let hasDirectory = false;

  if (dataTransfer.items && dataTransfer.items.length > 0) {
    for (let i = 0; i < dataTransfer.items.length; i++) {
      const item = dataTransfer.items[i] as DataTransferItem & {
        webkitGetAsEntry?: () => FileSystemEntryLike | null;
      };
      if (item.kind !== 'file') continue;
      const entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null;
      if (entry) {
        if (entry.isDirectory) hasDirectory = true;
        entries.push(entry);
      }
    }
  }

  if (hasDirectory && entries.length > 0) {
    const files: File[] = [];
    for (const entry of entries) {
      await traverseEntry(entry, files);
    }
    return files;
  }

  if (dataTransfer.files && dataTransfer.files.length > 0) {
    return Array.from(dataTransfer.files);
  }

  if (entries.length > 0) {
    const files: File[] = [];
    for (const entry of entries) {
      await traverseEntry(entry, files);
    }
    return files;
  }

  return [];
}
