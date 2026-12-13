import { z } from "zod"

import { paise } from "../money"

/** An amount in paise on the wire: a whole number, never below nought, branded as it parses. */
export const PaiseAmount = z.int().nonnegative().transform(paise)
