import Image from "next/image";
import mark from "@/app/icon.svg";

export function Logo({ className }: { className?: string }) {
  return (
    <Image
      src={mark}
      width={32}
      height={32}
      alt=""
      unoptimized
      className={className}
    />
  );
}
