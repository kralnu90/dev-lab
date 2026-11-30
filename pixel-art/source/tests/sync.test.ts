import { describe, it, expect, beforeEach } from 'vitest';
import { DriveClient } from '../src/app/sync/drive';
import { syncProjects, LocalStore, SyncState, SyncDeps } from '../src/app/sync/engine';
import { writeAseprite, readAseprite } from '../src/core/aseprite';
import { createSprite, getCel, Sprite, cloneSprite } from '../src/core/sprite';
import { rgba } from '../src/core/color';

import { FakeDrive } from './fakeDrive';

// ------------------------------------------------------------ fake device
class Device implements LocalStore {
  projects = new Map<string, { name: string; updatedAt: number; sprite: Sprite }>();
  states: Record<string, SyncState> = {};
  tombs: string[] = [];
  open: string | null = null;
  clock = 1000;
  private n = 0;
  constructor(public name: string) {}
  now() { return ++this.clock; }
  async list() { return [...this.projects].map(([id, p]) => ({ id, name: p.name, updatedAt: p.updatedAt })); }
  async loadSprite(id: string) { const p = this.projects.get(id); return p ? cloneSprite(p.sprite) : null; }
  async replaceSprite(id: string, sp: Sprite) { const p = this.projects.get(id)!; p.sprite = sp; p.updatedAt = this.now(); return p.updatedAt; }
  async createProject(sp: Sprite) { const id = `${this.name}-${++this.n}`; const t = this.now(); this.projects.set(id, { name: sp.name, updatedAt: t, sprite: sp }); return { id, updatedAt: t }; }
  getState(id: string) { return this.states[id]; }
  setState(id: string, s: SyncState) { this.states[id] = s; }
  deleteState(id: string) { delete this.states[id]; }
  allStates() { return this.states; }
  takeTombstones() { const t = this.tombs; this.tombs = []; return t; }
  putTombstones(ids: string[]) { this.tombs.push(...ids); }
  isOpen(id: string) { return this.open === id; }
  // helpers
  draw(id: string, x: number, color: number) { const p = this.projects.get(id)!; getCel(p.sprite, p.sprite.layers[0].id, p.sprite.frames[0].id)[x] = color; p.updatedAt = this.now(); }
  pixel(id: string, x: number) { const p = this.projects.get(id)!; return getCel(p.sprite, p.sprite.layers[0].id, p.sprite.frames[0].id)[x]; }
  idByName(name: string) { return [...this.projects].find(([, p]) => p.name === name)?.[0]; }
  delete(id: string) { const st = this.states[id]; if (st) this.tombs.push(st.fileId); delete this.states[id]; this.projects.delete(id); }
}

const RED = rgba(255, 0, 0), GREEN = rgba(0, 255, 0), BLUE = rgba(0, 0, 255);

describe('Drive sync', () => {
  let drive: FakeDrive;
  let folder: string;
  const sync = (dev: Device) => {
    const client = new DriveClient(drive.fetch, async () => 'token');
    const deps: SyncDeps = {
      drive: client, store: dev, projectsFolderId: folder, deviceName: dev.name,
      encode: (sp) => writeAseprite(sp),
      decode: (b, name) => readAseprite(b, name).sprite,
    };
    return syncProjects(deps);
  };

  beforeEach(async () => {
    drive = new FakeDrive();
    const client = new DriveClient(drive.fetch, async () => 'token');
    const root = await client.ensureFolder('Pixel Projects', 'root');
    folder = await client.ensureFolder('projects', root);
    expect(await client.ensureFolder('projects', root)).toBe(folder); // found, not duplicated
  });

  it('phone → tablet → laptop (Aseprite) → phone', async () => {
    const phone = new Device('phone'), tablet = new Device('tablet');

    // Create on the phone.
    const sp = createSprite({ name: 'Hero', width: 16, height: 16, palette: [RED, GREEN, BLUE], paletteName: 'p' });
    const { id: phoneId } = await phone.createProject(sp);
    phone.draw(phoneId, 0, RED);
    expect((await sync(phone)).uploaded).toEqual(['hero.aseprite']);

    // Tablet pulls it, edits, pushes.
    expect((await sync(tablet)).added).toEqual(['hero.aseprite']);
    const tabId = tablet.idByName('hero')!;
    expect(tablet.pixel(tabId, 0)).toBe(RED);
    tablet.draw(tabId, 1, GREEN);
    expect((await sync(tablet)).uploaded).toEqual(['hero.aseprite']);

    // Laptop: Aseprite (via rclone) opens the file, draws, saves over it.
    const file = drive.inFolder(folder)[0];
    const onLaptop = readAseprite(file.data, 'hero').sprite;
    getCel(onLaptop, onLaptop.layers[0].id, onLaptop.frames[0].id)[2] = BLUE;
    drive.laptopSave(file.id, writeAseprite(onLaptop));

    // Phone: both the tablet's and the laptop's changes arrive.
    const r = await sync(phone);
    expect(r.downloaded).toEqual(['hero.aseprite']);
    expect([phone.pixel(phoneId, 0), phone.pixel(phoneId, 1), phone.pixel(phoneId, 2)]).toEqual([RED, GREEN, BLUE]);
    expect(drive.inFolder(folder)).toHaveLength(1);
  });

  it('nothing changed → nothing downloaded or uploaded (small data use)', async () => {
    const phone = new Device('phone');
    await phone.createProject(createSprite({ name: 'A', width: 8, height: 8, palette: [RED], paletteName: 'p' }));
    await sync(phone);
    const before = drive.downloads;
    const r = await sync(phone);
    expect(r).toMatchObject({ uploaded: [], downloaded: [], added: [], conflicts: [], bytesDown: 0, bytesUp: 0 });
    expect(drive.downloads).toBe(before);
  });

  it('changed on two devices → keeps both copies, overwrites nothing', async () => {
    const phone = new Device('phone'), tablet = new Device('tablet');
    const { id: pid } = await phone.createProject(createSprite({ name: 'Sprite', width: 8, height: 8, palette: [RED], paletteName: 'p' }));
    await sync(phone);
    await sync(tablet);
    const tid = tablet.idByName('sprite')!;
    phone.draw(pid, 0, RED);
    tablet.draw(tid, 0, BLUE);
    await sync(phone);            // phone's edit reaches Drive first
    const r = await sync(tablet); // tablet edited the old version too
    expect(r.conflicts).toEqual(['sprite.aseprite']);
    const names = drive.inFolder(folder).map((f) => f.name).sort();
    expect(names).toEqual(['sprite (tablet conflict).aseprite', 'sprite.aseprite']);
    // Tablet now has both: Drive's version (phone's red) and its own (blue) as a copy.
    expect(tablet.pixel(tid, 0)).toBe(RED);
    expect(tablet.pixel(tablet.idByName('sprite (tablet conflict)')!, 0)).toBe(BLUE);
    // The phone gets the conflict copy too.
    expect((await sync(phone)).added).toEqual(['sprite (tablet conflict).aseprite']);
  });

  it('a file saved new on the laptop shows up in the app', async () => {
    const phone = new Device('phone');
    const sp = createSprite({ name: 'x', width: 16, height: 16, palette: [GREEN], paletteName: 'p' });
    getCel(sp, sp.layers[0].id, sp.frames[0].id)[5] = GREEN;
    drive.add('slime.aseprite', folder, writeAseprite(sp));
    drive.add('notes.txt', folder, new Uint8Array([1, 2, 3])); // ignored
    const r = await sync(phone);
    expect(r.added).toEqual(['slime.aseprite']);
    expect(phone.pixel(phone.idByName('slime')!, 5)).toBe(GREEN);
  });

  it('deleting in the app moves the Drive file to the trash', async () => {
    const phone = new Device('phone');
    const { id } = await phone.createProject(createSprite({ name: 'Old', width: 8, height: 8, palette: [RED], paletteName: 'p' }));
    await sync(phone);
    phone.delete(id);
    const r = await sync(phone);
    expect(r.trashed).toEqual(['old.aseprite']);
    expect(drive.inFolder(folder)).toHaveLength(0);
    expect([...drive.files.values()].find((f) => f.name === 'old.aseprite')!.trashed).toBe(true); // recoverable
  });

  it('a dropped connection loses nothing and the next sync finishes the job', async () => {
    const phone = new Device('phone');
    const { id } = await phone.createProject(createSprite({ name: 'Net', width: 8, height: 8, palette: [RED], paletteName: 'p' }));
    await sync(phone);
    phone.draw(id, 3, RED);
    drive.online = false;
    await expect(sync(phone)).rejects.toMatchObject({ offline: true });
    expect(phone.pixel(id, 3)).toBe(RED); // still saved on the device
    drive.online = true;
    expect((await sync(phone)).uploaded).toEqual(['net.aseprite']);
    expect(readAseprite(drive.inFolder(folder)[0].data).sprite.cels.size).toBe(1);
  });

  it('skips the sprite that is open in the editor', async () => {
    const phone = new Device('phone');
    const { id } = await phone.createProject(createSprite({ name: 'Busy', width: 8, height: 8, palette: [RED], paletteName: 'p' }));
    phone.open = id;
    const r = await sync(phone);
    expect(r.skippedOpen).toEqual(['Busy']);
    expect(drive.inFolder(folder)).toHaveLength(0);
  });
});
