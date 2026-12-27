"use client";

import { useState, type ComponentProps } from "react";
import NextLink from "next/link";

/**
 * The app's link. Next.js loads every linked page in advance as soon as its
 * link is on screen, and each of those is a full call to the server. With the sidebar, one
 * signed-in page view made about 20 calls instead of 1 or 2. Here a page is loaded in advance only
 * when someone points at or touches its link, which still gives it a head start on the click.
 *
 * Pass `prefetch` to decide for one link. `npm run lint:boundaries` refuses `next/link` everywhere else.
 */
export default function Link({ prefetch, onMouseEnter, onTouchStart, ...props }: ComponentProps<typeof NextLink>) {
  const [intended, setIntended] = useState(false);
  return (
    <NextLink
      {...props}
      prefetch={prefetch ?? (intended ? null : false)}
      onMouseEnter={(event) => {
        setIntended(true);
        onMouseEnter?.(event);
      }}
      onTouchStart={(event) => {
        setIntended(true);
        onTouchStart?.(event);
      }}
    />
  );
}
