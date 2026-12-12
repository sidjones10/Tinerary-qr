"use client"

import { ReportedCoverMedia } from "@/components/admin/reported-cover-media"
import { useState, useEffect, useCallback } from "react"
import Link from "next/link"
import {
  Flag,
  AlertTriangle,
  CheckCircle,
  XCircle,
  Eye,
  Clock,
  Loader2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Shield,
  Trash2,
  EyeOff,
  MessageSquare,
} from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { useToast } from "@/components/ui/use-toast"
import { AdminConfirmDialog } from "@/components/admin/admin-confirm-dialog"
import { useAdminTripActions } from "@/components/admin/use-admin-trip-actions"

type ReportStatus = "pending" | "reviewed" | "resolved" | "dismissed" | "all"

interface Report {
  id: string
  itinerary_id: string
  reporter_id: string
  reason: string
  description: string | null
  status: string
  admin_notes: string | null
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
  reporter: {
    id: string
    name: string | null
    username: string | null
    email: string | null
    avatar_url: string | null
  } | null
  itinerary: {
    id: string
    title: string
    user_id: string
    is_public: boolean
    image_url: string | null
    location: string | null
    owner: {
      id: string
      name: string | null
      username: string | null
      email: string | null
    } | null
  } | null
  reviewer: {
    id: string
    name: string | null
    username: string | null
  } | null
}

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: any }> = {
  pending: { label: "Pending", color: "text-amber-600 bg-amber-50 dark:bg-amber-900/20", icon: Clock },
  reviewed: { label: "Reviewed", color: "text-blue-600 bg-blue-50 dark:bg-blue-900/20", icon: Eye },
  resolved: { label: "Resolved", color: "text-green-600 bg-green-50 dark:bg-green-900/20", icon: CheckCircle },
  dismissed: { label: "Dismissed", color: "text-gray-600 bg-gray-50 dark:bg-gray-900/20", icon: XCircle },
}

const REASON_LABELS: Record<string, string> = {
  spam: "Spam",
  inappropriate: "Inappropriate Content",
  misleading: "Misleading Information",
  harassment: "Harassment",
  copyright: "Copyright Violation",
  other: "Other",
}

function formatDate(dateString: string): string {
  const date = new Date(dateString)
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffHours = Math.floor(diffMs / 3600000)
  const diffDays = Math.floor(diffMs / 86400000)

  if (diffHours < 1) {
    return "Just now"
  } else if (diffHours < 24) {
    return `${diffHours}h ago`
  } else if (diffDays < 7) {
    return `${diffDays}d ago`
  } else {
    return date.toLocaleDateString()
  }
}

export default function AdminReportsPage() {
  const [reports, setReports] = useState<Report[]>([])
  const [total, setTotal] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState<ReportStatus>("pending")
  const [page, setPage] = useState(1)
  const [selectedReport, setSelectedReport] = useState<Report | null>(null)
  const [reviewModalOpen, setReviewModalOpen] = useState(false)
  const [adminNotes, setAdminNotes] = useState("")
  const [isUpdating, setIsUpdating] = useState(false)
  const { toast } = useToast()
  const limit = 20

  const fetchReports = useCallback(async () => {
    setIsLoading(true)
    try {
      const response = await fetch(
        `/api/admin/reports?status=${statusFilter}&page=${page}&limit=${limit}`
      )
      const data = await response.json()

      if (!response.ok) throw new Error(data.error)

      setReports(data.reports || [])
      setTotal(data.total || 0)
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to fetch reports",
        variant: "destructive",
      })
    } finally {
      setIsLoading(false)
    }
  }, [statusFilter, page, toast])

  useEffect(() => {
    fetchReports()
  }, [fetchReports])

  const handleReview = async (status: string, action?: string) => {
    if (!selectedReport) return
    setIsUpdating(true)

    try {
      const response = await fetch("/api/admin/reports", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportId: selectedReport.id,
          status,
          adminNotes: adminNotes.trim() || undefined,
          action,
        }),
      })

      const data = await response.json()
      if (!response.ok) throw new Error(data.error)

      toast({
        title: "Report updated",
        description: `Report has been ${status}.`,
      })

      setReviewModalOpen(false)
      setSelectedReport(null)
      setAdminNotes("")
      fetchReports()
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to update report",
        variant: "destructive",
      })
    } finally {
      setIsUpdating(false)
    }
  }

  // Story 78: hiding or deleting the reported plan opens the shared confirm.
  // Once it's done, the report is marked resolved with the notes written.
  const [actionReport, setActionReport] = useState<{ report: Report; notes: string } | null>(null)
  const tripActions = useAdminTripActions(async () => {
    if (actionReport) {
      await fetch("/api/admin/reports", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reportId: actionReport.report.id, status: "resolved", adminNotes: actionReport.notes || undefined }),
      }).catch(() => {})
    }
    setActionReport(null)
    setSelectedReport(null)
    setAdminNotes("")
    fetchReports()
  })

  const actOnReported = (kind: "hide" | "delete") => {
    const report = selectedReport
    if (!report?.itinerary) return
    setActionReport({ report, notes: adminNotes.trim() })
    setReviewModalOpen(false)
    tripActions.open({ id: report.itinerary.id, title: report.itinerary.title }, kind, report.id)
  }

  const openReview = (report: Report) => {
    setSelectedReport(report)
    setAdminNotes(report.admin_notes || "")
    setReviewModalOpen(true)
  }

  const totalPages = Math.ceil(total / limit)
  const pendingCount = statusFilter === "pending" ? total : 0

  return (
    <div className="p-4 lg:p-8 max-w-[1200px] mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-8">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold text-[#2c2420] tracking-tight flex items-center gap-2">
            <Flag className="h-7 w-7 text-red-500" />
            Content Reports
          </h1>
          <p className="text-[#2c2420]/50 text-sm mt-1">
            Review and manage reported trips
          </p>
        </div>
      </div>

      {/* Status Filter Tabs */}
      <div className="flex gap-1 bg-white/60 dark:bg-card/60 rounded-xl p-1 border border-[#2c2420]/5 mb-6 overflow-x-auto">
        {(["pending", "reviewed", "resolved", "dismissed", "all"] as const).map((status) => {
          const config = STATUS_CONFIG[status]
          return (
            <button
              key={status}
              onClick={() => {
                setStatusFilter(status)
                setPage(1)
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap flex items-center gap-1.5 ${
                statusFilter === status
                  ? "bg-[#2c2420] text-white shadow-sm"
                  : "text-[#2c2420]/50 hover:text-[#2c2420]/80"
              }`}
            >
              {config ? <config.icon className="h-3 w-3" /> : <Flag className="h-3 w-3" />}
              {status === "all" ? "All" : config?.label || status}
            </button>
          )
        })}
      </div>

      {/* Reports List */}
      {isLoading ? (
        <div className="flex items-center justify-center min-h-[40vh]">
          <div className="text-center">
            <Loader2 className="h-8 w-8 animate-spin text-[#ffb88c] mx-auto mb-4" />
            <p className="text-[#2c2420]/60">Loading reports...</p>
          </div>
        </div>
      ) : reports.length === 0 ? (
        <Card className="bg-white/70 dark:bg-card/70 backdrop-blur border-[#2c2420]/5">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <div className="rounded-full bg-green-100 dark:bg-green-900/30 p-4 mb-4">
              <CheckCircle className="h-8 w-8 text-green-600" />
            </div>
            <h3 className="text-lg font-semibold text-[#2c2420] mb-2">No reports found</h3>
            <p className="text-sm text-[#2c2420]/50 max-w-sm">
              {statusFilter === "pending"
                ? "No pending reports to review. Great job keeping the platform safe!"
                : `No ${statusFilter === "all" ? "" : statusFilter} reports to display.`}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {reports.map((report) => {
            const statusConfig = STATUS_CONFIG[report.status] || STATUS_CONFIG.pending
            const StatusIcon = statusConfig.icon
            const reporter = report.reporter
            const itinerary = report.itinerary
            const owner = itinerary?.owner

            return (
              <Card
                key={report.id}
                className="bg-white/70 dark:bg-card/70 backdrop-blur border-[#2c2420]/5 hover:shadow-md transition-shadow cursor-pointer"
                onClick={() => openReview(report)}
              >
                <CardContent className="p-4">
                  <div className="flex items-start gap-4">
                    {/* Itinerary thumbnail */}
                    <div className="shrink-0 w-16 h-16 rounded-lg overflow-hidden bg-gradient-to-br from-[#ffb88c]/20 to-[#ff9a8b]/20">
                      {itinerary?.image_url ? (
                        <img
                          src={itinerary.image_url}
                          alt={itinerary.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <Flag className="h-6 w-6 text-[#d97a4a]/50" />
                        </div>
                      )}
                    </div>

                    {/* Report details */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2 mb-1">
                        <div>
                          <h3 className="text-sm font-semibold text-[#2c2420] truncate">
                            {itinerary?.title || "Deleted Trip"}
                          </h3>
                          <p className="text-xs text-[#2c2420]/40">
                            by {owner?.name || owner?.username || owner?.email || "Unknown"}
                            {itinerary?.location && ` · ${itinerary.location}`}
                          </p>
                        </div>
                        <div className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${statusConfig.color}`}>
                          <StatusIcon className="h-3 w-3" />
                          {statusConfig.label}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 mt-2">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-400">
                          <AlertTriangle className="h-3 w-3" />
                          {REASON_LABELS[report.reason] || report.reason}
                        </span>
                        <span className="text-xs text-[#2c2420]/40 flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {formatDate(report.created_at)}
                        </span>
                      </div>

                      {report.description && (
                        <p className="text-xs text-[#2c2420]/60 mt-2 line-clamp-2">
                          {report.description}
                        </p>
                      )}

                      <div className="flex items-center gap-2 mt-2">
                        <Avatar className="h-5 w-5">
                          <AvatarImage src={reporter?.avatar_url || undefined} />
                          <AvatarFallback className="bg-[#ffb88c]/20 text-[#d97a4a] text-[8px]">
                            {(reporter?.name || reporter?.email || "?")[0]?.toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <span className="text-xs text-[#2c2420]/50">
                          Reported by {reporter?.name || reporter?.username || reporter?.email || "Unknown"}
                        </span>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between mt-6">
          <p className="text-sm text-[#2c2420]/50">
            Showing {(page - 1) * limit + 1}-{Math.min(page * limit, total)} of {total} reports
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Review Modal */}
      <Dialog open={reviewModalOpen} onOpenChange={setReviewModalOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-[#ffb88c]" />
              Review Report
            </DialogTitle>
            <DialogDescription>
              Take action on this reported trip
            </DialogDescription>
          </DialogHeader>

          {selectedReport && (
            <div className="space-y-4 mt-2">
              {/* Report Info */}
              <div className="bg-gray-50 dark:bg-gray-900/30 rounded-lg p-4 space-y-3">
                <div>
                  <p className="text-xs font-medium text-[#2c2420]/40 uppercase">Trip</p>
                  <div className="flex items-center gap-2 mt-1">
                    <p className="text-sm font-semibold text-[#2c2420]">
                      <span className="as-typed">{selectedReport.itinerary?.title || "deleted"}</span>
                    </p>
                    {selectedReport.itinerary && (
                      <Link
                        href={`/event/${selectedReport.itinerary.id}`}
                        target="_blank"
                        className="text-[#ffb88c] hover:text-[#d97a4a]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    )}
                  </div>
                  <p className="text-xs text-[#2c2420]/50 mt-0.5">
                    by <span className="as-typed">{selectedReport.itinerary?.owner?.name || "unknown"}</span>
                  </p>
                </div>

                <div>
                  <p className="text-xs font-medium text-[#2c2420]/40 uppercase">Reason</p>
                  <p className="text-sm text-red-600 font-medium mt-0.5">
                    {REASON_LABELS[selectedReport.reason] || selectedReport.reason}
                  </p>
                </div>

                {selectedReport.description && (
                  <div>
                    <p className="text-xs font-medium text-[#2c2420]/40 uppercase">Details</p>
                    <p className="text-sm text-[#2c2420]/70 mt-0.5"><span className="as-typed">{selectedReport.description}</span></p>
                  </div>
                )}

                <div>
                  <p className="text-xs font-medium text-[#2c2420]/40 uppercase">Reported by</p>
                  <p className="text-sm text-[#2c2420]/70 mt-0.5">
                    <span className="as-typed">{selectedReport.reporter?.name || selectedReport.reporter?.email || "unknown"}</span> · {formatDate(selectedReport.created_at)}
                  </p>
                </div>

                {selectedReport.reviewer && (
                  <div>
                    <p className="text-xs font-medium text-[#2c2420]/40 uppercase">Previously reviewed by</p>
                    <p className="text-sm text-[#2c2420]/70 mt-0.5">
                      <span className="as-typed">{selectedReport.reviewer.name || selectedReport.reviewer.username}</span> · {selectedReport.reviewed_at ? formatDate(selectedReport.reviewed_at) : ""}
                    </p>
                  </div>
                )}
              </div>

              {selectedReport.itinerary && (
                <ReportedCoverMedia tripId={selectedReport.itinerary.id} onRemoved={() => handleReview("resolved")} />
              )}

              {/* Admin Notes */}
              <div>
                <Label htmlFor="admin-notes" className="text-sm font-medium">
                  Admin Notes
                </Label>
                <Textarea
                  id="admin-notes"
                  placeholder="Add notes about this review decision..."
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  className="mt-1.5 resize-none"
                  rows={3}
                />
              </div>

              {/* Actions */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#2c2420]/40 uppercase">Actions</p>

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleReview("dismissed")}
                    disabled={isUpdating}
                    className="text-gray-600 hover:text-gray-800 hover:bg-gray-50"
                  >
                    <XCircle className="h-4 w-4 mr-1.5" />
                    Dismiss
                  </Button>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleReview("reviewed")}
                    disabled={isUpdating}
                    className="text-blue-600 hover:text-blue-800 hover:bg-blue-50"
                  >
                    <MessageSquare className="h-4 w-4 mr-1.5" />
                    Mark Reviewed
                  </Button>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => actOnReported("hide")}
                    disabled={isUpdating || !selectedReport?.itinerary}
                    className="text-amber-600 hover:text-amber-800 hover:bg-amber-50"
                  >
                    <EyeOff className="h-4 w-4 mr-1.5" />
                    hide from discover…
                  </Button>

                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => actOnReported("delete")}
                    disabled={isUpdating || !selectedReport?.itinerary}
                  >
                    <Trash2 className="h-4 w-4 mr-1.5" />
                    delete…
                  </Button>
                </div>
              </div>

              {isUpdating && (
                <div className="flex items-center justify-center py-2">
                  <Loader2 className="h-5 w-5 animate-spin text-[#ffb88c] mr-2" />
                  <span className="text-sm text-[#2c2420]/60">Updating...</span>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
      <AdminConfirmDialog {...tripActions.dialog} />
    </div>
  )
}
