// Downloads the Pyodide libraries (including numpy, pandas, etc) from Github,
// unpacks it to public/pyodide/<version>-strype<N> and patches it (see PATCHES).  Only needs to be run:
// - After initial checkout of project from Git
// - When the Pyodide version is updated (change version in package.json, run npm install, then run this script).
// - When PATCH_REVISION below changes.
//
// The version segment in the destination path is deliberate, not incidental: it's what lets the
// deployed server mark this whole directory as cacheable forever (see indexURL in
// python-execution.ts, and the server config documented in APACHE_CONFIG.md) -- a stable,
// unversioned path would mean either never caching it (slow) or risking a browser never picking
// up a future Pyodide upgrade because the URL never changed.

const fs = require("fs");
const path = require("path");
const { Readable } = require("stream");
const { pipeline } = require("stream/promises");

const DEST_ROOT = path.resolve(__dirname, "../public/pyodide");

// Part of the folder name (and thus the URL).  Increase it whenever PATCHES changes, otherwise browsers
// which have cached the folder (it is served as immutable) will carry on using their old copy:
const PATCH_REVISION = 1;

// Changes we make to the downloaded Pyodide files:
const PATCHES = [
    {
        // Safari 27.2 has a bug (https://bugs.webkit.org/show_bug.cgi?id=329421) where, once the JIT has
        // optimised the caller, a strict mode tail call from Javascript into a Wasm function can pass the
        // wrong value for a floating point parameter.  This is the function which converts every Javascript
        // number to Python, so after a few thousand conversions Python receives 0 or garbage instead (in Strype,
        // e.g. actors jumping to the centre or edges of the world).  Storing the result before returning it
        // means the call is no longer a tail call.  This can be removed once Safari 27.2 is no longer in use.
        file: "pyodide.asm.js",
        find: 'if(e==="number")return Number.isSafeInteger(t)?_PyLong_FromDouble(t):_PyFloat_FromDouble(t);',
        replace: 'if(e==="number"){const n=Number.isSafeInteger(t)?_PyLong_FromDouble(t):_PyFloat_FromDouble(t);return n}',
    },
];

// --- Get pyodide version from package-lock.json ---
function getPyodideVersion() {
    const lockPath = path.resolve(__dirname, "../package-lock.json");

    if (!fs.existsSync(lockPath)) {
        throw new Error("package-lock.json not found");
    }

    const lock = JSON.parse(fs.readFileSync(lockPath, "utf-8"));

    // npm v7+ structure
    if (lock.packages && lock.packages["node_modules/pyodide"]) {
        return lock.packages["node_modules/pyodide"].version;
    }

    // fallback (older npm)
    if (lock.dependencies && lock.dependencies.pyodide) {
        return lock.dependencies.pyodide.version;
    }

    throw new Error("Could not find pyodide version in package-lock.json");
}

// The name of the folder under public/pyodide/ (also used by vite.config.mjs to form the URL):
function getPyodideDirName() {
    return `${getPyodideVersion()}-strype${PATCH_REVISION}`;
}

// --- Apply our patches to the unpacked files ---
function applyPatches(dir) {
    for (const {file, find, replace} of PATCHES) {
        const filePath = path.join(dir, file);
        const parts = fs.readFileSync(filePath, "utf-8").split(find);
        // Fail loudly, e.g. after a Pyodide upgrade, so that someone checks whether the patch is still needed:
        if (parts.length !== 2) {
            throw new Error(`Expected to find the code to patch exactly once in ${file} but found it ${parts.length - 1} times: ${find}`);
        }
        fs.writeFileSync(filePath, parts.join(replace));
    }
}

// --- Download file ---
async function download(url, dest) {
    console.log(`Downloading ${url} (300+MB; this can take a few minutes)`);

    const res = await fetch(url);

    if (!res.ok) {
        throw new Error(`Download failed: ${res.status} ${res.statusText}`);
    }

    const nodeStream = Readable.fromWeb(res.body);

    await pipeline(nodeStream, fs.createWriteStream(dest));
}

// --- Main ---
async function main() {
    // Only needed for downloading, and vite.config.mjs requires this file too, so don't load them at the top:
    const tar = require("tar");
    const bz2 = require("unbzip2-stream");

    const version = getPyodideVersion();
    console.log(`Using pyodide version: ${version}`);

    const url = `https://github.com/pyodide/pyodide/releases/download/${version}/pyodide-${version}.tar.bz2`;

    const tmpFile = path.resolve(__dirname, `../pyodide-${version}.tar.bz2`);
    const dirName = getPyodideDirName();
    const destDir = path.join(DEST_ROOT, dirName);

    // Clean the whole DEST_ROOT (not just this version's folder), so a version bump doesn't leave
    // the previous version's files sitting around alongside the new ones -- there's never a reason
    // to keep both, since nothing on the deployed site references the old version's URL any more:
    fs.rmSync(DEST_ROOT, { recursive: true, force: true });
    fs.mkdirSync(destDir, { recursive: true });

    // download
    await download(url, tmpFile);

    console.log("Extracting (can take a minute)...");

    await new Promise((resolve, reject) => {
        fs.createReadStream(tmpFile)
            .pipe(bz2())
            .pipe(
                tar.x({
                    cwd: destDir,
                    strip: 1, // removes top-level folder
                })
            )
            .on("finish", resolve)
            .on("error", reject);
    });

    fs.unlinkSync(tmpFile);

    applyPatches(destDir);

    console.log(`Pyodide ready in public/pyodide/${dirName}`);
}

module.exports = {getPyodideDirName, PATCHES};

// Only download when run as a script, not when required from elsewhere:
if (require.main === module) {
    main().catch((err) => {
        console.error(err);
        process.exit(1);
    });
}
