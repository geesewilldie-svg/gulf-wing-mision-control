import Image from "next/image";

export default function NexusBrandBanner() {
  return (
    <Image
      className="nexus-brand-banner"
      src="/brand/nexus-mission-control.webp"
      width={1671}
      height={941}
      sizes="(max-width: 700px) 100vw, 480px"
      alt="Nexus Mission Control above Earth, with Mission Control, Service Pro, Automotive and Sports"
    />
  );
}
