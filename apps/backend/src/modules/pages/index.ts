import { Module } from "@medusajs/framework/utils"

import PagesModuleService from "./service"

// The pages module (ADR 0175): the store's pages whose words and photographs the operator edits in
// Admin, each save a row of its own. Today that is About alone.
export const PAGES_MODULE = "pages"

export default Module(PAGES_MODULE, { service: PagesModuleService })
