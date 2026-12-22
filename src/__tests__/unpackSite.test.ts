// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * The archive of the site goes from a job that runs unreviewed code to one
 * that holds the credentials (.github/actions/unpack-site): it may bring a
 * dist folder of plain files, and nothing else.
 */

const script = resolve(__dirname, "../../.github/actions/unpack-site/unpack.py");

let base: string;
let build: string;
let workspace: string;
let archive: string;

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "unpack-site-"));
  build = join(base, "build");
  workspace = join(base, "workspace");
  archive = join(base, "artifact", "site.tgz");
  for (const folder of [build, workspace, join(base, "artifact")]) mkdirSync(folder);
  // What the deploy job has before the site arrives.
  writeFileSync(join(workspace, "firebase.json"), "ours");
  mkdirSync(join(workspace, ".github"));
  writeFileSync(join(workspace, ".github/action.yml"), "ours");
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

function site(files: Record<string, string> = { "dist/index.html": "home" }) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(build, path, ".."), { recursive: true });
    writeFileSync(join(build, path), text);
  }
}

/** Packed the way the workflows do (macOS adds `._` files unless told not to). */
function pack(...entries: string[]) {
  const env = { ...process.env, COPYFILE_DISABLE: "1" };
  execFileSync("tar", ["-czf", archive, ...entries], { cwd: build, env });
}

/** An archive no `tar` command would write: names and types chosen freely. */
function forge(entries: { name: string; type?: string; link?: string; text?: string }[]) {
  const code = `
import io, json, sys, tarfile
with tarfile.open(sys.argv[1], "w:gz") as out:
    for e in json.loads(sys.argv[2]):
        info = tarfile.TarInfo(e["name"])
        info.type = getattr(tarfile, e.get("type", "REGTYPE"))
        info.linkname = e.get("link", "")
        data = e.get("text", "").encode()
        info.size = len(data)
        out.addfile(info, io.BytesIO(data))
`;
  execFileSync("python3", ["-I", "-c", code, archive, JSON.stringify(entries)]);
}

function unpack() {
  const run = spawnSync("python3", ["-I", script, archive, workspace], { encoding: "utf8" });
  return { ok: run.status === 0, output: run.stdout + run.stderr };
}

/** Refused, and nothing left behind: neither in the workspace nor beside it. */
function expectRefused(reason: RegExp) {
  const { ok, output } = unpack();
  expect(ok).toBe(false);
  expect(output).toMatch(/^::error::Site archive refused/);
  expect(output).toMatch(reason);
  expect(readdirSync(workspace).sort()).toEqual([".github", "firebase.json"]);
  expect(readFileSync(join(workspace, "firebase.json"), "utf8")).toBe("ours");
  expect(readFileSync(join(workspace, ".github/action.yml"), "utf8")).toBe("ours");
  expect(readdirSync(base).sort()).toEqual(["artifact", "build", "workspace"]);
  expect(readdirSync(join(base, "artifact")).filter((name) => name !== "site.tgz")).toEqual([]);
}

const dist = { name: "dist", type: "DIRTYPE" };

describe("unpacking the site beside the credentials", () => {
  it("brings the whole site, hidden folders and odd names included", () => {
    const files = {
      "dist/index.html": "home",
      "dist/.well-known/assetlinks.json": "[]",
      "dist/texts/é à.json": "{}",
      [`dist/${"long".repeat(40)}/page.html`]: "deep",
    };
    site(files);
    pack("dist");
    expect(unpack()).toEqual({ ok: true, output: "dist: 4 files.\n" });
    for (const [path, text] of Object.entries(files)) {
      expect(readFileSync(join(workspace, path), "utf8")).toBe(text);
    }
    expect(readdirSync(join(base, "artifact"))).toEqual(["site.tgz"]);
  });

  it("refuses files beside dist", () => {
    site({ "dist/index.html": "home", "firebase.json": "theirs", ".github/action.yml": "theirs" });
    pack("dist", "firebase.json", ".github");
    expectRefused(/not in dist/);
  });

  it("refuses a dist that is a link, or a file", () => {
    mkdirSync(join(build, "elsewhere"));
    symlinkSync("elsewhere", join(build, "dist"));
    pack("dist");
    expectRefused(/link or a special file/);
    forge([{ name: "dist", text: "a file" }]);
    expectRefused(/no dist folder/);
    forge([{ name: "dist", type: "SYMTYPE", link: "." }, { name: "dist/firebase.json" }]);
    expectRefused(/link or a special file/);
  });

  it("refuses links and special files inside dist", () => {
    site();
    symlinkSync("/etc/hosts", join(build, "dist/hosts"));
    pack("dist");
    expectRefused(/link or a special file/);
    for (const type of ["SYMTYPE", "LNKTYPE", "FIFOTYPE", "CHRTYPE"]) {
      forge([dist, { name: "dist/x", type, link: "../firebase.json" }]);
      expectRefused(/link or a special file/);
    }
  });

  it("refuses paths that leave dist", () => {
    for (const name of [
      "dist/../firebase.json",
      "../firebase.json",
      "/tmp/firebase.json",
      "./firebase.json",
      "dist/./x",
      "distance/x",
    ]) {
      forge([dist, { name, text: "theirs" }]);
      expectRefused(/not in dist/);
    }
  });

  it("refuses the same name twice, and a file used as a folder", () => {
    forge([dist, { name: "dist/a" }, { name: "dist/a" }]);
    expectRefused(/twice/);
    forge([dist, { name: "dist/a" }, { name: "dist/a/b" }]);
    expectRefused(/refused/);
  });

  it("refuses an archive that is empty, cut or missing", () => {
    forge([]);
    expectRefused(/no dist folder/);
    writeFileSync(archive, "not an archive");
    expectRefused(/refused/);
    rmSync(archive);
    expectRefused(/missing/);
  });

  it("never writes over a dist that is already there", () => {
    site();
    pack("dist");
    mkdirSync(join(workspace, "dist"));
    expect(unpack().ok).toBe(false);
    expect(readdirSync(join(workspace, "dist"))).toEqual([]);
    rmSync(join(workspace, "dist"), { recursive: true });
    symlinkSync("nowhere", join(workspace, "dist"));
    expect(unpack().ok).toBe(false);
    expect(lstatSync(join(workspace, "dist")).isSymbolicLink()).toBe(true);
    expect(existsSync(join(workspace, "nowhere"))).toBe(false);
  });
});
