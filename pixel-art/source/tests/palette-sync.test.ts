import { describe, it, expect, beforeEach } from 'vitest';
import { FakeDrive } from './fakeDrive';
import { DriveClient } from '../src/app/sync/drive';
import { syncPalettes, paletteFileName } from '../src/app/sync/palettes';
import { StoredPalette, PaletteTombstone } from '../src/app/paletteStore';
import { rgba } from '../src/core/color';
import { parseGpl } from '../src/core/palettes';

const RED = rgba(255, 0, 77), TEAL = rgba(61, 219, 217), GOLD = rgba(255, 201, 77), INK = rgba(27, 23, 38);
let clock = 1000;
const tick = () => ++clock;

/** One device's palette list, behaving like src/app/paletteStore.ts. */
class Device {
  palettes: StoredPalette[] = [];
  tombs: PaletteTombstone[] = [];
  constructor(public name: string, private client: DriveClient, private folder: string) {}
  create(name: string, colors: number[]) { const p = { id: `${this.name}-${tick()}`, name, colors, updatedAt: tick() }; this.palettes.unshift(p); return p; }
  edit(name: string, patch: Partial<Pick<StoredPalette, 'name' | 'colors'>>) {
    const p = this.get(name)!; Object.assign(p, patch, { updatedAt: tick() });
  }
  remove(name: string) {
    const p = this.get(name)!;
    if (p.driveId) this.tombs.push({ driveId: p.driveId, driveMd5: p.driveMd5 });
    this.palettes = this.palettes.filter((x) => x !== p);
  }
  get(name: string) { return this.palettes.find((p) => p.name === name); }
  names() { return this.palettes.map((p) => p.name).sort(); }
  async sync() {
    const r = await syncPalettes(this.client, this.folder, this.palettes, this.tombs, this.name, tick());
    this.palettes = r.palettes; this.tombs = [];
    return r.report;
  }
}

describe('palette sync across phone, tablet and laptop', () => {
  let drive: FakeDrive, client: DriveClient, folder: string, phone: Device, tablet: Device;
  const files = () => drive.inFolder(folder).map((f) => f.name).sort();
  const fileText = (name: string) => new TextDecoder().decode(drive.inFolder(folder).find((f) => f.name === name)!.data);

  beforeEach(async () => {
    drive = new FakeDrive();
    client = new DriveClient(drive.fetch, async () => 'token');
    const root = await client.ensureFolder('Pixel Projects', 'root');
    folder = await client.ensureFolder('palettes', root);
    phone = new Device('phone', client, folder);
    tablet = new Device('tablet', client, folder);
  });

  it('a palette made on the phone shows up on the tablet as a .gpl Aseprite can read', async () => {
    phone.create('Sunset Potion', [RED, GOLD, INK]);
    expect((await phone.sync()).uploaded).toEqual(['Sunset Potion']);
    expect(files()).toEqual(['sunset-potion.gpl']);
    const gpl = parseGpl(fileText('sunset-potion.gpl'));
    expect(gpl.name).toBe('Sunset Potion');
    expect(gpl.colors).toEqual([RED, GOLD, INK]);
    expect((await tablet.sync()).added).toEqual(['Sunset Potion']);
    expect(tablet.get('Sunset Potion')!.colors).toEqual([RED, GOLD, INK]);
    // Nothing to do the second time round.
    const again = await phone.sync();
    expect([...again.uploaded, ...again.downloaded, ...again.added]).toEqual([]);
  });

  it('edits and renames travel both ways', async () => {
    phone.create('Swamp', [TEAL, INK]);
    await phone.sync(); await tablet.sync();
    tablet.edit('Swamp', { colors: [TEAL, INK, GOLD], name: 'Swamp Brew' });
    expect((await tablet.sync()).uploaded).toEqual(['Swamp Brew']);
    expect(files()).toEqual(['swamp-brew.gpl']); // renamed, not duplicated
    expect((await phone.sync()).downloaded).toEqual(['Swamp Brew']);
    expect(phone.names()).toEqual(['Swamp Brew']);
    expect(phone.get('Swamp Brew')!.colors).toEqual([TEAL, INK, GOLD]);
  });

  it('palettes saved by Aseprite on the laptop are imported, and laptop edits download', async () => {
    // Aseprite writes "Channels: RGBA" palettes.
    const aseGpl = 'GIMP Palette\nName: Laptop Lava\nChannels: RGBA\n#\n255   0  77 255 Untitled\n255 201  77 255 Untitled\n';
    const f = drive.add('laptop-lava.gpl', folder, new TextEncoder().encode(aseGpl), 'text/plain');
    expect((await phone.sync()).added).toEqual(['Laptop Lava']);
    expect(phone.get('Laptop Lava')!.colors).toEqual([RED, GOLD]);
    drive.laptopSave(f.id, new TextEncoder().encode(aseGpl + ' 27  23  38 255 Untitled\n'));
    expect((await phone.sync()).downloaded).toEqual(['Laptop Lava']);
    expect(phone.get('Laptop Lava')!.colors).toEqual([RED, GOLD, INK]);
  });

  it('deleting on one device moves the file to Drive trash and removes it everywhere', async () => {
    phone.create('Old Brew', [RED]);
    phone.create('Keeper', [TEAL]);
    await phone.sync(); await tablet.sync();
    tablet.remove('Old Brew');
    expect((await tablet.sync()).trashed).toEqual(['old-brew']);
    expect(files()).toEqual(['keeper.gpl']);
    expect([...drive.files.values()].find((x) => x.name === 'old-brew.gpl')!.trashed).toBe(true); // recoverable
    expect((await phone.sync()).removed).toEqual(['Old Brew']);
    expect(phone.names()).toEqual(['Keeper']);
  });

  it('a palette deleted on one device but edited on another is kept', async () => {
    phone.create('Fickle', [RED]);
    await phone.sync(); await tablet.sync();
    phone.remove('Fickle');
    tablet.edit('Fickle', { colors: [RED, GOLD] });
    await tablet.sync(); // tablet uploads its edit first
    await phone.sync(); // phone's delete sees the file changed, so it doesn't trash it
    expect(files()).toEqual(['fickle.gpl']);
    expect(phone.get('Fickle')!.colors).toEqual([RED, GOLD]);
  });

  it('editing the same palette on two devices keeps both versions', async () => {
    phone.create('Clash', [RED]);
    await phone.sync(); await tablet.sync();
    phone.edit('Clash', { colors: [RED, TEAL] });
    tablet.edit('Clash', { colors: [RED, GOLD] });
    await phone.sync();
    expect((await tablet.sync()).conflicts).toEqual(['Clash']);
    expect(tablet.get('Clash')!.colors).toEqual([RED, TEAL]); // Drive's (phone's) version
    expect(tablet.get('Clash (tablet conflict)')!.colors).toEqual([RED, GOLD]); // ours, kept
    expect(files()).toEqual(['clash-tablet-conflict.gpl', 'clash.gpl']);
    await phone.sync();
    expect(phone.names()).toEqual(['Clash', 'Clash (tablet conflict)']);
  });

  it('two different palettes with the same name both survive', async () => {
    phone.create('Moss', [TEAL]);
    tablet.create('Moss', [GOLD]);
    await phone.sync(); await tablet.sync();
    expect(files()).toEqual(['moss-2.gpl', 'moss.gpl']);
    await phone.sync();
    expect(phone.palettes.filter((p) => p.name === 'Moss').map((p) => p.colors)).toHaveLength(2);
  });

  it('links palettes uploaded by older versions instead of duplicating them', async () => {
    drive.add('db-mix.gpl', folder, new TextEncoder().encode('GIMP Palette\nName: DB Mix\n#\n255   0  77\n'), 'text/plain');
    phone.palettes = [{ id: 'legacy', name: 'DB Mix', colors: [RED], updatedAt: 1 }];
    await phone.sync();
    expect(files()).toEqual(['db-mix.gpl']);
    expect(phone.palettes).toHaveLength(1);
    expect(phone.palettes[0].driveId).toBeTruthy();
  });

  it('nothing is lost when the connection drops', async () => {
    phone.create('Offline Elixir', [GOLD]);
    drive.online = false;
    await expect(phone.sync()).rejects.toThrow();
    expect(phone.get('Offline Elixir')).toBeTruthy();
    drive.online = true;
    expect((await phone.sync()).uploaded).toEqual(['Offline Elixir']);
  });

  it('makes tidy, unique file names', () => {
    expect(paletteFileName('Sunset Potion!', new Set())).toBe('sunset-potion.gpl');
    expect(paletteFileName('Moss', new Set(['moss.gpl']))).toBe('moss-2.gpl');
    expect(paletteFileName('✨', new Set())).toBe('palette.gpl');
  });
});
