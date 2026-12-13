import BusinessProfileClient from "./BusinessProfileClient";
import { loadPublicBusinessPayload } from "@/lib/businessDetailServer";

/**
 * r34 (B3): a server component in front of the (unchanged) client profile.
 * A published business is loaded here, with the same code as the public API,
 * so its cover image (the LCP) and its content arrive in the HTML instead of
 * after JS -> API -> render. For anything else the client fetches as before.
 * Title, description and share image stay in ./layout.tsx (generateMetadata).
 */
export default async function BusinessProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const initialPayload = await loadPublicBusinessPayload(id);
  return <BusinessProfileClient id={id} initialPayload={initialPayload} />;
}
