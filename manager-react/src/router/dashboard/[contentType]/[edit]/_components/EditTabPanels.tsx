'use client'

import { ITERATOR_FIELD_NAME } from '@rakun-kit/core/client'
import { TemplateModulesContext } from '../_fields/ListField/templateModules'
import type { FieldValue } from '../_fields/shared'
import type { ListFieldValueItem } from '@rakun-kit/core/client'

import { AlertTriangle } from 'lucide-react'

import ContentTypeEdit from '../ContentTypeEdit'
import { useEditPageContext } from '../_context/EditPageContext'
import VersionHistory from './Versions'
import { RouteLayoutModuleTabContent } from './RouteLayoutModuleTabContent'
import { ContentVariants } from './LocaleVariants'
import { SeoTabContent } from './SeoTabContent'
import { CollaborativeTemplateEditor } from './CollaborativeTemplateEditor'
import { VisualModuleScope } from '../_context/VisualEditorContext'

import { TabsContent } from '@/components/ui/tabs'
import { ScrollArea } from '@/components/ui/scroll-area'
import { decodeCamelCase } from '@/helpers/decode-camel-case'
import { useTranslations } from '@/i18n'
import { cn } from '@/lib/utils'

export const EditTabPanels = ({
  moduleNavigationInset = false,
  standaloneInfo = false,
}: {
  moduleNavigationInset?: boolean
  standaloneInfo?: boolean
}) => {
  const t = useTranslations()
  const {
    activeTab,
    canRestoreVersions,
    contentType,
    contentTypeId,
    contentTypeName,
    form,
    hasVersioning,
    hasLocaleVariants,
    onAfterRestore,
    routeLayout,
    sections,
    template,
  } = useEditPageContext()
  const infoFields = sections.hasNonIterables ? (
    <ContentTypeEdit
      key={`info:${form.formRevision}`}
      defaultData={form.draft.current}
      ref={form.nonIterablesRef}
      contentType={sections.nonIterables}
      id={contentTypeName}
      collaborative
    />
  ) : null

  return (
    <div className="h-full min-h-0">
      <ScrollArea
        hidden={activeTab === 'seo'}
        className="h-full min-h-0 pr-2"
        data-rakun-manager-edit-scroll-area
      >
        <div className={'min-h-full min-w-0'}>
          {sections.hasIterables ? (
            <TabsContent
              value="content"
              forceMount
              hidden={activeTab !== 'content'}
              className="w-full h-full"
              data-rakun-manager-tab-panel="content"
              data-tour="content-edit-fields"
            >
              <VisualModuleScope value={{ source: 'content' }}>
                <TemplateModulesContext.Provider
                  value={
                    template.enabled
                      ? {
                          fieldId: `${contentTypeName}.${ITERATOR_FIELD_NAME}`,
                          modules: (template.state?.modules ??
                            []) as ListFieldValueItem<FieldValue>[],
                        }
                      : undefined
                  }
                >
                  <ContentTypeEdit
                    key={`iterables:${form.formRevision}`}
                    defaultData={form.draft.current}
                    ref={form.iterablesRef}
                    contentType={sections.iterables}
                    parentContentType={contentType}
                    id={contentTypeName}
                    collapsible
                    hideTitle
                    collaborative
                  />
                </TemplateModulesContext.Provider>
              </VisualModuleScope>
            </TabsContent>
          ) : null}
          {template.enabled && template.contentType && template.defaultData ? (
            <TabsContent
              value="template"
              forceMount
              hidden={activeTab !== 'template'}
              className="w-full h-full"
              data-rakun-manager-tab-panel="template"
              data-tour="content-edit-fields"
            >
              <div className="mb-2 flex items-start gap-3 rounded-md border manager-status manager-status-warning p-3 text-sm">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <p>
                  {t('contentEdit.sharedTemplateWarning', {
                    contentType: contentType.menu?.title
                      ? t(contentType.menu.title)
                      : decodeCamelCase(contentTypeName),
                  })}
                </p>
              </div>
              <VisualModuleScope value={{ source: 'template' }}>
                <div
                  className={
                    template.state?.canUpdate ? undefined : 'pointer-events-none opacity-70'
                  }
                  aria-disabled={!template.state?.canUpdate}
                >
                  {template.state?.canUpdate ? (
                    <CollaborativeTemplateEditor
                      ref={template.ref}
                      contentType={template.contentType}
                      initialData={template.defaultData}
                      parentContentType={contentType}
                      onPendingChange={template.onPendingChange}
                      onStatusChange={template.onStatusChange}
                      sourceRevision={template.state.revision}
                    />
                  ) : (
                    <ContentTypeEdit
                      key={`template:${template.state?.revision ?? 'new'}`}
                      defaultData={template.defaultData}
                      ref={template.ref}
                      contentType={template.contentType}
                      parentContentType={contentType}
                      id={`${contentTypeName}Template`}
                      collapsible
                      hideTitle
                    />
                  )}
                </div>
              </VisualModuleScope>
            </TabsContent>
          ) : null}
          {standaloneInfo ? (
            <div data-tour="content-edit-fields">{infoFields}</div>
          ) : sections.hasNonIterables ? (
            <TabsContent
              value="info"
              forceMount
              hidden={activeTab !== 'info'}
              className="w-full h-full"
              data-tour="content-edit-fields"
            >
              {infoFields}
            </TabsContent>
          ) : null}
          {routeLayout.routeLayoutModules.map((layoutModule) => (
            <RouteLayoutModuleTabContent key={layoutModule._id} layoutModule={layoutModule} />
          ))}
          {hasLocaleVariants ? (
            <TabsContent value="variants">
              <ContentVariants />
            </TabsContent>
          ) : null}
          {hasVersioning && contentTypeId ? (
            <TabsContent value="history">
              <VersionHistory
                contentType={contentTypeName}
                documentId={contentTypeId}
                canRestore={canRestoreVersions}
                onRestored={onAfterRestore}
              />
            </TabsContent>
          ) : null}
        </div>
      </ScrollArea>
      {sections.hasSeo ? (
        <TabsContent
          value="seo"
          forceMount
          hidden={activeTab !== 'seo'}
          className="h-full min-h-0 w-full"
          data-tour="content-edit-fields"
        >
          <SeoTabContent />
        </TabsContent>
      ) : null}
    </div>
  )
}
