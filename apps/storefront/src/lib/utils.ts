import { createCn } from "cn/engine"

import tables from "./cn-tables"

// shadcn's parts join their classes with cn, and a later class of a group replaces an earlier one.
// The cn package's own tables know only Tailwind's default names, so they read text-h3 as a colour
// and cn("text-h3 text-kajal") dropped the type role. These tables are compiled from theme.css by
// `npm run cn:tables`, and cn-tables.test.ts fails when the file and the stylesheet differ.
export const cn = createCn(tables)
