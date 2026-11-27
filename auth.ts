import NextAuth from "next-auth"
import Google from "next-auth/providers/google"
import { isEmailAllowed } from "@/lib/auth-config"

declare module "next-auth" {
  interface Session {
    user: { id: string; email: string | null; name?: string | null; image?: string | null }
  }
}

/**
 * Google is the only way in, and the session lives in a signed cookie (JWT). Nothing is stored on the server.
 * This module is only used when sign-in is on (see lib/auth-config.ts); with it off, no request reaches it.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Google({
      clientId: process.env.AUTH_GOOGLE_ID,
      clientSecret: process.env.AUTH_GOOGLE_SECRET,
    }),
  ],
  secret: process.env.AUTH_SECRET,
  trustHost: true,
  session: { strategy: "jwt" },
  pages: { signIn: "/signin", error: "/signin" },
  callbacks: {
    signIn({ profile }) {
      if (profile?.email_verified === false) return false
      return isEmailAllowed(profile?.email)
    },
    jwt({ token, user }) {
      if (user?.id) token.sub = user.id
      return token
    },
    session({ session, token }) {
      session.user.id = typeof token.sub === "string" ? token.sub : ""
      session.user.email = typeof token.email === "string" ? token.email : ""
      return session
    },
  },
})
