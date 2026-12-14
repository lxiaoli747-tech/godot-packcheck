# Contributing

If the checker misses a dependency or reports an incorrect path, start with a small example. Include the Godot version, operating system, expected result and exact message. Replace any private filenames and remove assets, credentials and unrelated scripts. A synthetic project with a one-pixel texture is usually enough.

The scanner in `src/packcheck.js` runs in a local HTML page and a command-line tool. Keep both offline. Add the smallest synthetic case to `tests/fixtures.py` and an assertion to `tests/test.cjs`.

## Run the suite

Use Node.js 22 or 24 plus Python 3.10+ on PATH. No packages are installed.

```sh
node --test tests/test.cjs
```

The fixture builder creates temporary archives using the Python standard library. Tests cover Unicode, nested roots, case mismatches, collisions, missing files, relative references, shader includes, comments, UID fallbacks, invalid archives, scan limits and command-line behavior. To regenerate the two public examples, run `python3 tests/fixtures.py tmp` and copy only `clean.zip` and `broken.zip` into `examples`.

Before proposing a release, test both example archives with a clean Godot import on a case-sensitive filesystem. Check the viewer in both languages. Explain any changes to the output format.
