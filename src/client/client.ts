import fs from 'fs';
import path from 'path';
import {
    DpmError,
    depsOf,
    fetchTree,
    isCid,
    Kubo,
    KuboError,
    ManifestError,
    readManifest,
    readPackageFolder,
} from '../core';

/**
 * Creates the project's package, adds it to Kubo (which pins it) and returns its CID. The package is the project
 * folder without `deps/` and hidden files (names starting with `.`). The project must have a dpm.json.
 */
export async function pack(dir: string, kubo: Kubo): Promise<string> {
    readManifest(dir);
    return kubo.addFolder(readPackageFolder(dir));
}

/**
 * A package and every package it depends on, recursively, each once: the package first. For example, to pin a
 * whole tree: `dpm package tree <cid> --flat | ipfs pin add`.
 */
export async function tree(cid: string, kubo: Kubo): Promise<string[]> {
    return Object.keys((await fetchTree(kubo, [cid])).packages);
}

/**
 * Writes the package `cid` into `dir`: the folder must exist and be empty, so that it becomes a project made of that
 * package's files, its dpm.json included. Change it and pack it, and you have a new package made from an old one.
 * Hidden entries (a .git, say) may already be there: they are never part of a package. Its dependencies aren't
 * installed (run install next), and nothing is pinned. A package that isn't there, or isn't a DPM package, writes
 * nothing.
 */
export async function unpack(dir: string, cid: string, kubo: Kubo): Promise<void> {
    if (!isCid(cid)) throw new ManifestError(`Not a CID: '${cid}'`);
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new DpmError(`There is no folder at ${dir}`);
    if (fs.readdirSync(dir).some((name) => !name.startsWith('.')))
        throw new DpmError(`${dir} is not empty: unpack into an empty folder`);
    try {
        await kubo.fetch(cid);
    } catch (e) {
        throw new KuboError(`Could not fetch ${cid}: ${(e as Error).message}`);
    }
    await depsOf(kubo, cid); // only a DPM package, checked before anything is written
    // Written next to its final place, then moved in: an unpack that fails halfway leaves the folder empty.
    const tmp = path.join(dir, `.dpm-unpack-${process.pid}`);
    fs.rmSync(tmp, { recursive: true, force: true });
    try {
        await kubo.exportTo(cid, tmp);
        for (const name of fs.readdirSync(tmp)) fs.renameSync(path.join(tmp, name), path.join(dir, name));
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
}
