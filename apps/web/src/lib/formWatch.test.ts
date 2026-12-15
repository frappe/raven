import { readdirSync, readFileSync } from "fs"
import path from "path"
import { describe, expect, it } from "vitest"

const SOURCE_ROOT = path.resolve(__dirname, "..")

/** watch called with field names or nothing, which reads values. A callback subscribes instead. */
const VALUE_WATCH = /\.watch\(\s*(["'`[]|\))/

const isSourceFile = (file: string) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file)

describe("form values read while rendering", () => {
    // React Compiler caches form.watch on the form object, so the value never updates.
    it("come from useWatch", () => {
        const offenders = readdirSync(SOURCE_ROOT, { recursive: true, encoding: "utf8" })
            .filter(isSourceFile)
            .filter((file) => VALUE_WATCH.test(readFileSync(path.join(SOURCE_ROOT, file), "utf8")))
        expect(offenders).toEqual([])
    })
})
