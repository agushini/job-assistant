"use client";
// Client component only because usePathname reads the browser URL; the layout itself stays a server component.

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "./NavBar.module.css";

const links = [
  { href: "/", label: "Home" },
  { href: "/upload", label: "Upload" },
  { href: "/profile", label: "Profile" },
] as const;

export default function NavBar() {
  const pathname = usePathname();

  return (
    <nav className={styles.nav} aria-label="Main">
      {links.map(({ href, label }) => {
        const isActive = pathname === href;
        return (
          <Link
            key={href}
            href={href}
            className={isActive ? `${styles.link} ${styles.active}` : styles.link}
            aria-current={isActive ? "page" : undefined}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
