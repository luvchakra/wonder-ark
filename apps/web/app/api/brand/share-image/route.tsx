import { ImageResponse } from "next/og";
import { brandPicture } from "@cofounderai/core/brand/picture";
import { loadBrand } from "@cofounderai/core/brand/load";

/** BRAND-14: the picture a shared link shows once the platform has its own name or logo.
 * Until then the built-in artwork is used (app/layout.tsx). */
export async function GET() {
  const { name, tagline, logoUrl, logoDarkUrl, secondaryColor } = await loadBrand();
  const address = logoDarkUrl ?? logoUrl;
  // The name stands in when the picture can't be read.
  const picture = address ? await brandPicture(address) : null;
  const logo = picture ? `data:image/png;base64,${picture.toString("base64")}` : null;
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 32,
        padding: 80,
        background: secondaryColor,
        color: "#ffffff",
      }}
    >
      {logo ? (
        // A logo made for light backgrounds goes on a white card.
        <div style={{ display: "flex", padding: 32, borderRadius: 24, background: logoDarkUrl ? "transparent" : "#ffffff" }}>
          {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
          <img src={logo} height={180} />
        </div>
      ) : (
        <div style={{ display: "flex", fontSize: 112, textAlign: "center" }}>{name}</div>
      )}
      <div style={{ display: "flex", fontSize: 44, opacity: 0.85, textAlign: "center" }}>{tagline}</div>
    </div>,
    { width: 1200, height: 630, headers: { "Cache-Control": "public, max-age=300, s-maxage=300" } },
  );
}
