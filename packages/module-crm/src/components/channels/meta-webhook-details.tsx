import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@cofounderai/core/ui/collapsible";

/** CRM-META-APP-01: the two values a business pastes into its own Meta app so customer
 * messages are sent here. Neither is a secret worth hiding: the token only answers Meta's
 * one-time check of the address. */
export function MetaWebhookDetails({ callbackUrl, verifyToken, field }: { callbackUrl: string; verifyToken: string; field: string }) {
  return (
    <Collapsible className="text-sm">
      <CollapsibleTrigger className="text-muted-foreground underline underline-offset-2">Values for your Meta app&apos;s webhook</CollapsibleTrigger>
      <CollapsibleContent>
        <dl className="flex flex-col gap-2 pt-3">
          <div>
            <dt className="text-xs text-muted-foreground">Callback URL</dt>
            <dd className="select-all break-all">{callbackUrl}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Verify token</dt>
            <dd className="select-all break-all">{verifyToken}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Subscribe to</dt>
            <dd>{field}</dd>
          </div>
        </dl>
      </CollapsibleContent>
    </Collapsible>
  );
}
