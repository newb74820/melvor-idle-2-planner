import { describe, expect, it } from 'vitest';
import { buildPck } from './pck-fixtures';
import { readPckEntry, readPckIndex } from './pck';

const MAGIC_BYTES = [0x47, 0x44, 0x50, 0x43];

function embeddedExecutable(pack: Uint8Array, trailingBytes: number): Blob {
  const executable = new Uint8Array(128);
  executable[0] = 0x4d;
  executable[1] = 0x5a;
  const footer = new Uint8Array(12);
  new DataView(footer.buffer).setBigUint64(0, BigInt(pack.length), true);
  footer.set(MAGIC_BYTES, 8);
  return new Blob([executable, pack, footer, new Uint8Array(trailingBytes)]);
}

describe('Godot pack reader', () => {
  it('reads an embedded pack before a trailing Windows signature', async () => {
    const contents = new TextEncoder().encode('{"current":true}');
    const blob = embeddedExecutable(buildPck({ 'Data/MelvorBase.json': contents }, 3), 10_120);

    const index = await readPckIndex(blob);
    const entry = index.entries.find((candidate) => candidate.path === 'Data/MelvorBase.json');

    expect(entry).toBeDefined();
    await expect(readPckEntry(blob, entry!)).resolves.toEqual(contents);
  });
});
