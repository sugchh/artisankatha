import { BUSINESS, SUPPORT_HOURS_LINE, phoneText, whatsAppHref } from "@artisankatha/shared"
import {
  ChevronDownIcon,
  ClockIcon,
  MailIcon,
  MessageCircleIcon,
  PhoneIcon,
  type LucideIcon,
} from "lucide-react"
import Link from "next/link"
import type { ReactNode } from "react"

import { ChalkAside } from "@/components/editorial/chalk-aside"
import { Markdown } from "@/components/editorial/markdown"
import { Lead } from "@/components/information/lead"
import { QuestionList } from "@/components/information/question-list"
import { LandOnPart } from "@/components/layout/land-on-part"
import { CRUMBS, HELP_AND_CONTACT, POLICY_LINKS } from "@/components/layout/navigation"
import { PageBreadcrumb } from "@/components/layout/page-breadcrumb"
import { buttonVariants, flushLink } from "@/components/ui/button-variants"
import { plainText } from "@/lib/business-settings"
import { readHelpContent, type FaqQuestion } from "@/lib/content"
import {
  factRow,
  factTerm,
  factValue,
  headedSection,
  pageFrame,
  phoneInset6,
  sectionHeadingCell,
  sectionWordsCell,
  tallLink,
} from "@/lib/layout"
import { GRIEVANCE_RESPONSE, REGISTERED_ADDRESS, mailtoHref, telHref } from "@/lib/seller"
import { cn } from "@/lib/utils"

// Help and contact (DESIGN.md, Help and the policies; ADR 0125): the chalk aside over the h1, the
// lead and when someone answers; the three ways to reach the stall, with no contact form; the
// questions, "Where's my order?" first and open; the seller's details; and the grievance officer.
// India's E-Commerce Rules ask for the last two. The words are content/help.md's, and every contact
// and number is the business record's, so Next.js draws the page once, at the build.
const { support, grievance_officer: officer } = BUSINESS
const SECTION = "mt-12 lg:mt-16 xl:mt-24"

type Channel = Readonly<{
  Icon: LucideIcon
  name: string
  value: string
  /** What the channel is good for. */
  line: string
  action: string
  href: string
}>

/**
 * A way to reach the stall: a khadi card with its icon on a cotton disc, its name, its value, what
 * it is good for, and its link drawn as an outline button. The button sits at the card's foot, so
 * the three line up. A long address breaks inside the card.
 */
function ChannelCard({ channel }: { channel: Channel }) {
  const { Icon, name, value, line, action, href } = channel
  return (
    <li
      className={`flex flex-col gap-5 rounded-lg border border-transparent bg-khadi bg-clip-padding p-6 lg:p-8 ${phoneInset6}`}
    >
      <span className="flex size-12 items-center justify-center rounded-pill bg-cotton text-kajal">
        <Icon size={24} className="size-6" aria-hidden="true" focusable="false" />
      </span>
      <div>
        <h3 className="text-h3 text-kajal">{name}</h3>
        <p className="mt-2 text-body font-bold wrap-anywhere text-kajal">{value}</p>
        <p className="mt-2 text-small text-dust">{line}</p>
      </div>
      <a
        href={href}
        className={cn(
          buttonVariants({ variant: "outline" }),
          "mt-auto shrink self-start max-md:flex-wrap",
          phoneInset6
        )}
      >
        <Icon aria-hidden="true" focusable="false" />
        {action}
      </a>
    </li>
  )
}

/** The questions share a name, so the browser closes the one that is open as another opens. */
const QUESTIONS = "questions"

/**
 * A question: a native disclosure drawn as a card, its question a 72 px row with a chevron that
 * turns over as it opens, one open at a time by the owner's choice. An open card fills with khadi.
 * It carries the question's anchor, so the footer's "Where's my order?" lands on it.
 */
function Question({ question, open }: { question: FaqQuestion; open: boolean }) {
  return (
    <details
      id={question.anchor}
      open={open}
      name={QUESTIONS}
      className="group scroll-mt-6 rounded-md border border-jute bg-clip-padding px-6 open:border-khadi open:bg-khadi"
    >
      <summary className="flex min-h-18 cursor-pointer list-none items-center justify-between gap-4 py-3 text-lead font-bold text-kajal [&::-webkit-details-marker]:hidden">
        {question.question}
        <ChevronDownIcon
          size={20}
          className="size-5 shrink-0 group-open:rotate-180"
          aria-hidden="true"
          focusable="false"
        />
      </summary>
      <div className="pb-6">
        <Markdown body={question.answer} />
      </div>
    </details>
  )
}

function Facts({ children }: { children: ReactNode }) {
  return <dl className="grid gap-y-3 text-body">{children}</dl>
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className={`${factRow} gap-x-4`}>
      <dt className={factTerm}>{term}</dt>
      <dd className={factValue}>{children}</dd>
    </div>
  )
}

export async function HelpPage() {
  const help = await readHelpContent()
  const channels: readonly Channel[] = [
    {
      Icon: MessageCircleIcon,
      name: "WhatsApp",
      value: phoneText(support.whatsapp),
      line: help.whatsapp_line,
      action: "WhatsApp us",
      href: whatsAppHref(support.whatsapp),
    },
    {
      Icon: MailIcon,
      name: "Email",
      value: support.email,
      line: help.email_line,
      action: "Email us",
      href: mailtoHref(support.email),
    },
    {
      Icon: PhoneIcon,
      name: "Phone",
      value: phoneText(support.phone),
      line: help.phone_line,
      action: "Call us",
      href: telHref(support.phone),
    },
  ]
  return (
    <div className={pageFrame}>
      <PageBreadcrumb
        trail={[CRUMBS.home]}
        page={{ name: HELP_AND_CONTACT.label, path: CRUMBS.help.path }}
      />
      <div className="mt-6 lg:mt-10">
        <ChalkAside state="help" />
        <h1 className="mt-2 text-h1 text-kajal">{help.title}</h1>
        <Lead text={plainText(help.lead)} />
        <p className="mt-3 flex max-w-measure items-start gap-2 text-body text-kajal">
          <ClockIcon
            size={20}
            className="mt-0.5 size-5 shrink-0"
            aria-hidden="true"
            focusable="false"
          />
          {SUPPORT_HOURS_LINE}
        </p>
      </div>

      <section aria-labelledby="channels-heading" className="mt-10 lg:mt-12">
        <h2 id="channels-heading" className="text-h2 text-kajal">
          Ways to reach us
        </h2>
        {/* Three across from 768 px while each card has 13.5rem, then two, then one. */}
        <ul
          role="list"
          className="mt-6 grid gap-4 md:grid-cols-[repeat(auto-fit,minmax(13.5rem,1fr))] lg:gap-6"
        >
          {channels.map((channel) => (
            <ChannelCard key={channel.name} channel={channel} />
          ))}
        </ul>
      </section>

      <section aria-labelledby="questions-heading" className={`${SECTION} ${headedSection}`}>
        <h2 id="questions-heading" className={`text-h2 text-kajal ${sectionHeadingCell}`}>
          Common questions
        </h2>
        <QuestionList className={`mt-6 flex flex-col gap-3 ${sectionWordsCell}`}>
          {help.questions.map((question, index) => (
            <Question key={question.anchor} question={question} open={index === 0} />
          ))}
        </QuestionList>
        <LandOnPart />
      </section>

      <section aria-labelledby="seller-heading" className={`${SECTION} ${headedSection}`}>
        <h2 id="seller-heading" className={`text-h2 text-kajal ${sectionHeadingCell}`}>
          Who you&apos;re buying from
        </h2>
        <div className={`mt-6 ${sectionWordsCell}`}>
          <Facts>
            <Fact term="Legal name">
              {BUSINESS.legal_name}, under {BUSINESS.project_of}
            </Fact>
            <Fact term="Trading as">
              {BUSINESS.trade_name}, a project of {BUSINESS.project_of}
            </Fact>
            <Fact term="GSTIN">{BUSINESS.gstin}</Fact>
            <Fact term="Registered address">{REGISTERED_ADDRESS}</Fact>
          </Facts>
        </div>
      </section>

      {/* The words and the facts side by side while the words keep 16rem and the facts 24rem, and
          one under the other when they can't, as with the text enlarged. */}
      <section
        aria-labelledby="grievance-heading"
        className={`flex flex-wrap gap-x-6 gap-y-6 rounded-lg border border-jute p-6 md:p-10 ${SECTION} ${phoneInset6}`}
      >
        <div className="flex-[1_1_16rem]">
          <h2 id="grievance-heading" className="text-h2 text-kajal">
            Grievance officer
          </h2>
          <p className="mt-3 max-w-measure text-body text-kajal">{help.grievance_line}</p>
          <Link
            href={POLICY_LINKS.grievance.href}
            className={`mt-2 justify-start text-left ${flushLink}`}
          >
            Grievance redressal policy
          </Link>
        </div>
        <div className="flex-[2_1_24rem]">
          <Facts>
            <Fact term="Name">
              {officer.name}, {officer.designation}
            </Fact>
            <Fact term="Email">
              <a
                href={mailtoHref(officer.email)}
                className={`${tallLink} max-w-full wrap-anywhere`}
              >
                {officer.email}
              </a>
            </Fact>
            <Fact term="Address">{REGISTERED_ADDRESS}</Fact>
            <Fact term="Response">{GRIEVANCE_RESPONSE}</Fact>
          </Facts>
        </div>
      </section>
    </div>
  )
}
