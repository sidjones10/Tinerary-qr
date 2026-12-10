import { AppHeader } from "@/components/app-header"
import { Loader2 } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

export default function AuthCallbackLoading() {
  return (
    <div className="brand-page flex min-h-screen flex-col lowercase !bg-[var(--brand-tint)]">
      <AppHeader />
      <div className="flex flex-1 items-center justify-center p-4">
      <Card className="brand-card w-full max-w-md">
        <CardHeader className="text-center">
          <CardTitle>Verifying Account</CardTitle>
          <CardDescription>Please wait while we verify your email...</CardDescription>
        </CardHeader>
        <CardContent className="text-center">
          <div className="flex flex-col items-center space-y-4">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
            <p className="text-sm text-muted-foreground">This may take a few moments</p>
          </div>
        </CardContent>
      </Card>
      </div>
    </div>
  )
}
