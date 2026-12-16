import { createFileRoute, notFound } from '@tanstack/react-router'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'

export const Route = createFileRoute('/_dev/design')({
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw notFound()
  },
  component: Design,
})

function Design() {
  return (
    <main className="content collection">
      <h1>Design preview</h1>
      {(['light', 'dark'] as const).map((mode) => (
        <section
          key={mode}
          data-theme={mode}
          style={{ colorScheme: mode }}
          className="collection border-border bg-background text-foreground rounded-xl border p-5"
        >
          <h2>{mode === 'light' ? 'Light' : 'Dark'}</h2>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary">Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="link">Link style</Button>
            <Button variant="destructive">Destructive</Button>
            <Button loading>Saving</Button>
          </div>
          <div className="my-4 grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Inputs</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3">
                <Label htmlFor={`${mode}-preview-input`}>Product name</Label>
                <Input
                  id={`${mode}-preview-input`}
                  placeholder="Product name"
                />
                <Label htmlFor={`${mode}-preview-description`}>
                  Description
                </Label>
                <Textarea id={`${mode}-preview-description`} />
                <Label>
                  <Checkbox /> Include out-of-stock items
                </Label>
                <Label>
                  <Switch /> Notify me
                </Label>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Navigation and feedback</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3">
                <Badge variant="secondary">In stock</Badge>
                <Skeleton className="h-6 w-full" />
                <Tabs defaultValue="overview">
                  <TabsList>
                    <TabsTrigger value="overview">Overview</TabsTrigger>
                    <TabsTrigger value="details">Details</TabsTrigger>
                  </TabsList>
                  <TabsContent value="overview">Product overview</TabsContent>
                  <TabsContent value="details">
                    Product specifications
                  </TabsContent>
                </Tabs>
                <Accordion type="single" collapsible>
                  <AccordionItem value="shipping">
                    <AccordionTrigger>Shipping</AccordionTrigger>
                    <AccordionContent>
                      Shipping is calculated at checkout.
                    </AccordionContent>
                  </AccordionItem>
                </Accordion>
                <Dialog>
                  <DialogTrigger asChild>
                    <Button variant="outline">Open dialog</Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Product details</DialogTitle>
                      <DialogDescription>
                        Review the selected product.
                      </DialogDescription>
                    </DialogHeader>
                  </DialogContent>
                </Dialog>
              </CardContent>
            </Card>
          </div>
        </section>
      ))}
    </main>
  )
}
