<template>
  <UModal
    v-model:open="isOpen"
    :dismissible="!isRunning"
    :title="t('editor.ai_chat.title')"
    :description="t('editor.ai_chat.subtitle')"
    :content="{ onCloseAutoFocus: restoreFocus }"
    :ui="{ content: 'max-w-2xl h-[86dvh] sm:h-[80dvh] overflow-hidden p-0' }"
  >
    <template #content>
      <div class="ai-chat flex h-full flex-col overflow-hidden bg-white" data-testid="ai-chat-modal">
        <header class="flex shrink-0 items-start justify-between gap-3 border-b border-ink-100 px-5 py-3.5">
          <div class="flex min-w-0 items-start gap-2.5">
            <span class="ai-chat-spark mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white" aria-hidden="true">
              <UIcon name="i-heroicons-sparkles" class="h-4 w-4" />
            </span>
            <div class="min-w-0">
              <h2 class="truncate text-base font-semibold text-ink-900">{{ t('editor.ai_chat.title') }}</h2>
              <!-- Only until the conversation starts. It explains what this
                   panel is for, which stops being news the moment there is a
                   reply on screen — and on a phone it was two permanent lines
                   of chrome above a transcript owners already found long. The
                   modal's own `description` keeps it for screen readers
                   throughout. -->
              <p v-if="!messages.length" class="mt-0.5 text-xs leading-5 text-ink-500">{{ t('editor.ai_chat.subtitle') }}</p>
            </div>
          </div>
          <div class="flex shrink-0 items-center gap-2">
            <!-- An organisation's pool: used, left and until when, with how
                 requests are counted one click away. Nothing otherwise. -->
            <EnterpriseUsageChip
              v-if="contractWorkspace"
              :workspace="contractWorkspace"
            />
            <UButton
              color="neutral"
              variant="ghost"
              size="sm"
              icon="i-heroicons-x-mark"
              :disabled="isRunning"
              :aria-label="t('common.close')"
              class="h-9 w-9 shrink-0 justify-center px-0"
              data-testid="ai-chat-close"
              @click="close"
            />
          </div>
        </header>

        <!-- Locked: AI is disabled for this workspace. Said up front rather than
             letting someone write a message that will only be refused. -->
        <div v-if="!canUseAi" class="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center" data-testid="ai-chat-locked">
          <span class="flex h-12 w-12 items-center justify-center rounded-xl bg-ink-100 text-ink-700" aria-hidden="true">
            <UIcon name="i-heroicons-lock-closed" class="h-6 w-6" />
          </span>
          <div>
            <p class="text-base font-semibold text-ink-900">{{ t('editor.ai_chat.locked_title') }}</p>
            <p class="mx-auto mt-1 max-w-sm text-sm leading-6 text-ink-600">{{ t('editor.ai_chat.locked_body') }}</p>
          </div>
          <UButton
            color="primary"
            icon="i-heroicons-sparkles"
            :label="t('editor.ai_chat.locked_cta')"
            data-testid="ai-chat-upgrade"
            @click="requestUpgrade"
          />
        </div>

        <template v-else>
          <!--
            Drop anywhere. The composer's paperclip is a small target and a
            document is usually already on screen next to the browser — the
            gesture people reach for first is dragging it onto the conversation,
            not hunting for a button inside it. The whole panel takes the drop,
            and says so only while something is over it.
          -->
          <div
            class="relative flex min-h-0 flex-1 flex-col"
            data-testid="ai-chat-dropzone"
            @dragenter.prevent="onDragEnter"
            @dragover.prevent="onDragOver"
            @dragleave="onDragLeave"
            @drop.prevent="onDrop"
          >
            <div
              v-if="isDropTarget"
              class="pointer-events-none absolute inset-2 z-30 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brand-400 bg-brand-50/90 text-center"
              data-testid="ai-chat-drop-target"
            >
              <UIcon name="i-heroicons-document-arrow-up" class="h-8 w-8 text-brand-600" aria-hidden="true" />
              <p class="text-sm font-semibold text-brand-900">{{ t('editor.ai_chat.document.drop_title') }}</p>
              <p class="text-xs text-brand-800">{{ t('editor.ai_chat.document.drop_body') }}</p>
            </div>

          <!-- Transcript. A live region so a screen-reader user hears the
               assistant's reply and the list of what it changed, rather than
               having to go looking for text that appeared silently. `polite`
               because a turn takes seconds and never needs to interrupt. -->
          <div
            ref="transcriptEl"
            class="flex-1 overflow-y-auto px-5 py-4"
            role="log"
            aria-live="polite"
            aria-relevant="additions"
            :aria-label="t('editor.ai_chat.transcript_label')"
            data-testid="ai-chat-transcript"
            @scroll="onTranscriptScroll"
          >
            <div v-if="messages.length === 0" class="flex h-full flex-col items-center justify-center gap-4 text-center">
              <p class="max-w-sm text-sm leading-6 text-ink-500">{{ t('editor.ai_chat.empty_state') }}</p>
              <ul class="flex flex-wrap justify-center gap-2">
                <li v-for="idea in ideas" :key="idea.key">
                  <button
                    type="button"
                    class="rounded-full border border-ink-200 bg-white px-3 py-1.5 text-xs font-medium text-ink-700 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                    :data-testid="`ai-chat-idea-${idea.key}`"
                    @click="applyIdea(idea)"
                  >
                    {{ idea.label }}
                  </button>
                </li>
              </ul>
            </div>

            <!--
              Grouped by turn, not by message. An even gap between every
              message left a question and its answer as far apart as two
              unrelated exchanges, so a long transcript read as a list of
              fragments. A reply now sits close under the message that caused
              it, and the air goes between turns instead.
            -->
            <ul v-else class="space-y-2">
              <li
                v-for="message in messages"
                :key="message.id"
                :class="message.role === 'user' ? 'pt-3 first:pt-0' : ''"
              >
                <!-- The author's own words, as a bubble. The reply is not one;
                     see below. -->
                <div v-if="message.role === 'user'" class="flex justify-end">
                  <div
                    class="min-w-0 max-w-[85%] rounded-2xl bg-brand-600 px-3.5 py-2.5 text-sm leading-6 text-white [overflow-wrap:anywhere]"
                    data-testid="ai-chat-message-user"
                  >
                    <!--
                      What went with the message, named inside it.

                      Names only, and not a link: the files are deleted as soon
                      as they have been read, so anything that looked openable
                      would be a broken promise the first time it was clicked.
                      This is the record of what the assistant was given.
                    -->
                    <ul
                      v-if="message.attachments && message.attachments.length"
                      class="mb-1.5 space-y-1"
                      data-testid="ai-chat-message-attachments"
                    >
                      <li
                        v-for="(name, nameIndex) in message.attachments"
                        :key="nameIndex"
                        class="flex items-center gap-1.5 rounded-lg bg-white/15 px-2 py-1 text-xs"
                      >
                        <UIcon name="i-heroicons-paper-clip" class="size-3.5 shrink-0" aria-hidden="true" />
                        <span class="truncate" dir="auto">{{ name }}</span>
                      </li>
                    </ul>
                    <span v-if="message.content">{{ message.content }}</span>
                    <span v-else class="text-white/80">{{ t('editor.ai_chat.document.files_only') }}</span>
                  </div>
                </div>

                <!--
                  A reply is a receipt, not a chat bubble.

                  It used to be one, and everything a turn had to say was
                  stacked inside it: the model's sentence, the same fact again
                  as a status heading, the rejected operations, the model's
                  prose about those same rejections, a standing reminder that
                  the editor is not a save, the list of what changed, the way
                  back, and three suggestions. Eight strata for one edit — with
                  the only part generated from what really happened, the change
                  list, sixth down and in the smallest type on screen.

                  What an owner opens this for is *what happened to my form*. So
                  that leads: one status line, then the edits, then anything
                  that did not happen. The grey panel went with the duplication;
                  a reply that says one thing does not need a box drawn round it
                  to be told apart from the message above it.
                -->
                <div
                  v-else
                  class="min-w-0 text-sm leading-6 [overflow-wrap:anywhere]"
                  data-testid="ai-chat-message-assistant"
                >
                  <!-- A turn that did not happen is still part of the
                       conversation, not an alarm over it. It used to render as
                       a red panel *and* a red bubble — the same sentence twice,
                       in the loudest colour available, above a composer it
                       pushed down the screen. Non-technical owners read that as
                       something broken rather than as "say that another way".

                       So it stays in the transcript where every other reply
                       lives: muted text, one small amber line naming the
                       outcome. Nothing moves, nothing is repeated, and the
                       message they sent is already back in the box below, ready
                       to edit. -->
                  <p
                    v-if="message.notice"
                    class="mb-1 flex items-center gap-1.5 text-xs font-medium leading-5 text-amber-700"
                    data-testid="ai-chat-error-label"
                  >
                    <UIcon name="i-heroicons-exclamation-circle" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {{ t('editor.ai_chat.not_applied') }}
                  </p>

                  <!--
                    The model's own sentence — and only when there is one.

                    On a turn that touched the form the server does not send a
                    sentence about *this* turn at all: it sends the fixed line
                    for the outcome status, the same characters every time.
                    Printed above a status line that says the same thing in
                    other words, it made two consecutive edits render
                    identically, and an owner who had asked for two different
                    things could not tell whether the second had run. It had.
                    Answers and plans are the other way round — there the
                    summary is the reply, and it is the point of the turn.
                  -->
                  <p
                    v-if="proseFor(message)"
                    class="whitespace-pre-wrap text-ink-800"
                    :role="message.notice ? 'status' : undefined"
                    :data-testid="message.notice ? 'ai-chat-error' : undefined"
                  >{{ proseFor(message) }}</p>

                  <!-- A turn that both edited and explained. The prose above is
                       suppressed on those turns, so this is the explanation. -->
                  <p
                    v-if="message.answer && message.answer !== message.content?.trim()"
                    class="whitespace-pre-wrap text-ink-800"
                    :data-testid="`ai-chat-answer-${message.id}`"
                  >{{ message.answer }}</p>

                  <!--
                    What happened to the form. One line naming the outcome, then
                    the edits themselves, rendered from the result's change list
                    after local application.
                  -->
                  <div
                    v-if="message.execution || message.applicationStatus || message.changes?.length"
                    class="mt-2 space-y-0.5"
                    :data-testid="`ai-chat-outcome-${message.id}`"
                  >
                    <p class="flex flex-wrap items-baseline gap-x-1.5 text-xs leading-5">
                      <UIcon
                        :name="outcomeIcon(message)"
                        class="h-3.5 w-3.5 shrink-0 translate-y-0.5"
                        :class="outcomeTone(message)"
                        aria-hidden="true"
                      />
                      <span
                        class="font-semibold text-ink-800"
                        :data-testid="`ai-chat-status-${message.id}`"
                      >{{ executionStatusLabel(message) }}</span>
                      <!--
                        Where saving is answered — in the one line that is
                        already making a claim about the form.

                        It used to be its own paragraph under every applied
                        turn: two sentences telling an owner that what they were
                        reading was not a save confirmation and to go and look
                        at the toolbar, repeated for the length of the
                        conversation. The fact has to be here, because this
                        panel must never be read as "saved". But it belongs
                        beside the outcome it qualifies, said once and quietly,
                        rather than as a standing disclaimer with a block of
                        space of its own.
                      -->
                      <span
                        v-if="message.applicationStatus === 'applied' && !message.rolledBack"
                        :class="workingFormStore.saveError ? 'font-medium text-amber-700' : 'text-ink-500'"
                        :data-testid="`ai-chat-persistence-${message.id}`"
                        role="status"
                      ><span class="text-ink-300" aria-hidden="true">·</span> {{ persistenceLabel(message) }}</span>
                    </p>

                    <div v-if="message.changes?.length">
                      <!--
                        A long turn used to print every edit it made, so asking
                        for "a contact form in Hebrew" answered with a paragraph
                        and then eleven more lines of receipts. Above five the
                        list folds behind its own count; below it, a disclosure
                        costs more attention than it saves.
                      -->
                      <button
                        v-if="message.changes.length > CHANGE_SUMMARY_THRESHOLD"
                        type="button"
                        class="ai-chat-tap -mx-1 flex w-full items-center gap-1.5 rounded-md px-1 py-0.5 text-start text-xs font-medium leading-5 text-ink-600 transition-colors hover:bg-ink-50 hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                        :aria-expanded="isChangesExpanded(message)"
                        :data-testid="`ai-chat-changes-toggle-${message.id}`"
                        @click="toggleChanges(message)"
                      >
                        <UIcon
                          :name="isChangesExpanded(message)
                            ? 'i-heroicons-chevron-down'
                            : (isRtl ? 'i-heroicons-chevron-left' : 'i-heroicons-chevron-right')"
                          class="h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span>{{ t('editor.ai_chat.changes_count', { count: message.changes.length }, message.changes.length) }}</span>
                      </button>

                      <!--
                        Each entry that still points at a live block is a
                        button: the assistant covers the form it just edited, so
                        "which field is that, and did it get it right?" would
                        otherwise mean closing the modal and hunting.

                        The block's own kind is printed beside its name. Two
                        turns that both add something the owner called "test
                        table" are otherwise two identical lines — which is
                        exactly how a second request came to look like a repeat
                        of the first, when in fact both had run and produced
                        different blocks. The kind is what tells them apart, and
                        it is also the quickest way to see that the assistant
                        reached for a text block where a matrix was asked for.
                      -->
                      <ul v-if="isChangesExpanded(message)" :class="message.changes.length > CHANGE_SUMMARY_THRESHOLD ? 'mt-0.5' : ''">
                        <li v-for="(change, index) in message.changes" :key="`${message.id}-${index}`">
                          <component
                            :is="isReviewable(change, message) ? 'button' : 'span'"
                            :type="isReviewable(change, message) ? 'button' : undefined"
                            class="group flex w-full items-start gap-1.5 rounded-md py-0.5 text-start text-sm leading-5"
                            :class="[
                              isReviewable(change, message)
                                ? 'ai-chat-tap px-1 -mx-1 transition-colors hover:bg-ink-50 hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500'
                                : '',
                              isWarningChange(change) ? 'text-amber-800' : 'text-ink-700',
                            ]"
                            :title="isReviewable(change, message) ? t('editor.ai_chat.review_change') : undefined"
                            :data-testid="isReviewable(change, message) ? `ai-chat-review-${change.id}` : undefined"
                            @click="isReviewable(change, message) && reviewChange(change)"
                          >
                            <UIcon
                              :name="changeIcon(change.type)"
                              class="mt-0.5 h-3.5 w-3.5 shrink-0"
                              :class="changeTone(change)"
                              aria-hidden="true"
                            />
                            <span class="min-w-0 flex-1">
                              {{ changeLabel(change) }}<span v-if="changeTypeLabel(change)" class="text-ink-500"> · {{ changeTypeLabel(change) }}</span><!--
                                An email the form sends is a saved setting, not part
                                of the unsaved form the undo button restores. Said on
                                every one of these rows rather than only after an undo,
                                because the moment it matters is the moment the owner
                                decides whether they still need to undo anything else.
                              --><span
                                v-if="change.type === 'notifications'"
                                class="text-ink-500"
                              > · {{ t('editor.ai_chat.changes.notification_saved') }}</span>
                            </span>
                            <UIcon
                              v-if="isReviewable(change, message)"
                              :name="isRtl ? 'i-heroicons-chevron-left' : 'i-heroicons-chevron-right'"
                              class="ai-chat-affordance mt-0.5 h-3.5 w-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-70 group-focus-visible:opacity-70"
                              aria-hidden="true"
                            />
                          </component>
                        </li>
                      </ul>
                    </div>
                  </div>

                  <!--
                    Personal links the turn prepared — the thing the owner came
                    for when they named a client and that client's values. Each
                    is a card to copy from, never something already sent, and
                    under them the caveats that hold for all of them: one list,
                    said once, rather than repeated on every card.
                  -->
                  <div
                    v-if="message.prefillLinks?.length"
                    :data-testid="`ai-chat-prefill-links-${message.id}`"
                  >
                    <AiChatPrefillLinkCard
                      v-for="(link, linkIndex) in message.prefillLinks"
                      :key="`${message.id}-link-${linkIndex}`"
                      :link="link"
                      :rolled-back="Boolean(message.rolledBack)"
                      @copied="logEvent('ai_chat_prefill_link_copied', { links: message.prefillLinks.length })"
                      @opened="logEvent('ai_chat_prefill_link_opened', { links: message.prefillLinks.length })"
                    />
                    <ul
                      v-if="prefillNoticesFor(message).length"
                      class="mt-2 space-y-1 text-xs leading-5 text-ink-600"
                      :data-testid="`ai-chat-prefill-notices-${message.id}`"
                    >
                      <li
                        v-for="notice in prefillNoticesFor(message)"
                        :key="notice.code"
                        class="flex items-start gap-1.5"
                        :data-testid="`ai-chat-prefill-notice-${notice.code}`"
                      >
                        <UIcon
                          :name="notice.warning ? 'i-heroicons-exclamation-triangle' : 'i-heroicons-information-circle'"
                          class="mt-0.5 h-3.5 w-3.5 shrink-0"
                          :class="notice.warning ? 'text-amber-600' : 'text-ink-400'"
                          aria-hidden="true"
                        />
                        <span :class="notice.warning ? 'text-amber-800' : ''">{{ notice.text }}</span>
                      </li>
                    </ul>
                    <p
                      v-if="message.restored"
                      class="mt-1 text-xs leading-5 text-ink-500"
                      :data-testid="`ai-chat-prefill-restored-${message.id}`"
                    >{{ t('editor.ai_chat.prefill_links.restored') }}</p>
                  </div>

                  <!--
                    Rows the turn read out of a list the owner gave, for the
                    form's batch fill list. Nothing is saved until the owner
                    adds them from the card, and no response is created here.
                  -->
                  <AiChatBatchFillCard
                    v-if="message.batchFill"
                    :proposal="message.batchFill"
                    :form-id="formId"
                    @saved="(status) => markBatchFillSaved(message, status)"
                  />

                  <!--
                    What a whole-file import brought in.

                    The count is the receipt the owner checks against their
                    paper form. When the copy is larger than the plan lets a
                    form be saved, it still lands whole - a form cut at the cap
                    is what "only the first page came back" was - and this says
                    so, with the numbers, beside the one action that lifts it.
                  -->
                  <div
                    v-if="message.documentImport?.imported > 0 && message.applicationStatus === 'applied' && !message.rolledBack"
                    class="mt-2 text-xs leading-5"
                    :data-testid="`ai-chat-import-${message.id}`"
                  >
                    <p class="flex items-start gap-1.5 text-ink-600">
                      <UIcon name="i-heroicons-document-duplicate" class="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden="true" />
                      <span data-testid="ai-chat-import-receipt">{{ importReceipt(message.documentImport) }}</span>
                    </p>
                    <div
                      v-if="showsImportOverage(message)"
                      class="mt-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900"
                      role="status"
                      data-testid="ai-chat-import-over-limit"
                    >
                      <p class="font-semibold">
                        {{ t(isDraft ? 'editor.ai_chat.import.over_limit_title_draft' : 'editor.ai_chat.import.over_limit_title', { fields: fieldOverage.current, limit: fieldOverage.limit }) }}
                      </p>
                      <p class="mt-1">
                        {{ t(isDraft ? 'editor.ai_chat.import.over_limit_body_draft' : 'editor.ai_chat.import.over_limit_body', { excess: fieldOverage.current - fieldOverage.limit }, fieldOverage.current - fieldOverage.limit) }}
                      </p>
                      <UButton
                        size="xs"
                        color="primary"
                        class="mt-2"
                        icon="i-heroicons-sparkles"
                        data-testid="ai-chat-import-upgrade"
                        @click="upgradeForImport"
                      >
                        {{ t('editor.ai_chat.import.upgrade') }}
                      </UButton>
                    </div>
                  </div>

                  <!--
                    Everything the turn could not do, in one place.

                    This arrived as three separate lists in the same amber: the
                    rejected operations with their reason codes, the model's own
                    prose about those same rejections, and the validation
                    verdict. Stacked, they frequently said one thing three ways
                    — a plan limit appeared as "not done: signature field", then
                    as "this capability is not available on your plan", then as
                    a sentence from the model to the same effect. One group, one
                    heading, one colour, and identical sentences collapsed.
                  -->
                  <div
                    v-if="problemsFor(message).length"
                    class="mt-2 text-xs leading-5 text-amber-800"
                    data-testid="ai-chat-limitations"
                  >
                    <p class="flex items-start gap-1.5 font-semibold text-amber-900">
                      <UIcon name="i-heroicons-exclamation-triangle" class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{{ t('editor.ai_chat.outcomes.not_done', { count: problemsFor(message).length }, problemsFor(message).length) }}</span>
                    </p>
                    <ul class="ps-5">
                      <li
                        v-for="problem in problemsFor(message)"
                        :key="problem.key"
                        :data-testid="problem.testid"
                      >{{ problem.text }}</li>
                    </ul>
                  </div>

                  <!-- Consequential work waits here.

                       The assistant applies its edits as it makes them, which
                       is right until an edit destroys something: a block
                       carrying submitted answers, or a mode switch pruning
                       blocks nobody named. Those stop and ask, and the card
                       names what would go rather than warning in the abstract —
                       "3 blocks will be removed" is not a decision anyone can
                       make.

                       This is the one thing left in the transcript that still
                       gets a panel of its own. It is a question, not a report,
                       and it is the only place where reading on costs something
                       irreversible. -->
                  <div
                    v-if="message.confirmation"
                    class="mt-2.5 rounded-xl border p-3"
                    :class="message.confirmation.status === 'pending'
                      ? 'border-amber-300 bg-amber-50'
                      : 'border-ink-200 bg-white'"
                    :data-testid="`ai-chat-confirmation-${message.id}`"
                  >
                    <template v-if="message.confirmation.status === 'pending'">
                      <p class="flex items-start gap-1.5 text-xs font-semibold leading-5 text-amber-900">
                        <UIcon name="i-heroicons-exclamation-triangle" class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{{ confirmationTitle(message.confirmation) }}</span>
                      </p>
                      <p class="mt-1 text-xs leading-5 text-amber-800">
                        {{ confirmationBody(message.confirmation) }}
                      </p>

                      <ul class="mt-2 space-y-0.5">
                        <li
                          v-for="(block, index) in message.confirmation.removes"
                          :key="`${message.id}-remove-${index}`"
                          class="flex items-start gap-1.5 text-xs leading-5 text-amber-900"
                        >
                          <UIcon name="i-heroicons-trash" class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span class="min-w-0 flex-1">{{ block.name || t('editor.ai_chat.untitled_block') }}</span>
                        </li>
                      </ul>

                      <div class="mt-3 flex flex-wrap items-center gap-2">
                        <UButton
                          color="error"
                          size="xs"
                          :label="confirmationConfirmLabel(message.confirmation)"
                          :disabled="isRunning"
                          :data-testid="`ai-chat-confirm-${message.id}`"
                          @click="confirmProposal(message)"
                        />
                        <UButton
                          color="neutral"
                          variant="outline"
                          size="xs"
                          :label="t('editor.ai_chat.confirm.decline')"
                          :disabled="isRunning"
                          :data-testid="`ai-chat-decline-${message.id}`"
                          @click="declineProposal(message)"
                        />
                      </div>
                    </template>

                    <p
                      v-else
                      class="flex items-center gap-1.5 text-xs font-medium leading-5 text-ink-500"
                    >
                      <UIcon
                        :name="resolvedConfirmationIcon(message.confirmation.status)"
                        class="h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      {{ confirmationStatusLabel(message) }}
                    </p>
                  </div>

                  <!--
                    A signing round waits here for the owner. It is saved,
                    not applied: the round decides who receives every future
                    response, so nothing reaches the builder's endpoint until
                    they say yes.
                  -->
                  <AiChatSigningRoundCard
                    v-if="message.signingRound"
                    :round="message.signingRound"
                    :disabled="isRunning"
                    @confirm="confirmSigningRound(message)"
                    @decline="declineSigningRound(message)"
                  />

                  <!--
                    A connection, or a change to whether the form is open:
                    the same question, one card each.
                  -->
                  <AiChatRequestCard
                    v-for="(request, requestIndex) in message.requests || []"
                    :key="`${message.id}-request-${requestIndex}`"
                    :request="request"
                    :disabled="isRunning"
                    @confirm="confirmRequest(message, request)"
                    @confirm-next-free="confirmRequest(message, request, $event)"
                    @decline="declineRequest(request)"
                  />

                  <UButton
                    v-if="message.openPage === 'summary' && form?.id && form?.slug"
                    :to="{ name: 'forms-slug-show-summary', params: { slug: form.slug } }"
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-heroicons-chart-bar"
                    class="mt-2"
                    data-testid="ai-chat-open-summary"
                  >
                    {{ t('editor.ai_chat.open_summary') }}
                  </UButton>

                  <!--
                    The way back, at the size of an undo rather than of a
                    decision. It was an outlined button, which put a second pill
                    on a row the jump-to-latest control already floats over, and
                    read as one of two things being offered rather than as the
                    quiet escape hatch it is.
                  -->
                  <div v-if="message.snapshot" class="mt-1">
                    <button
                      v-if="!message.rolledBack"
                      type="button"
                      class="ai-chat-tap -mx-1 inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-xs font-medium leading-5 text-ink-600 underline-offset-2 transition-colors hover:bg-ink-50 hover:text-ink-900 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50"
                      :disabled="isRunning"
                      :data-testid="`ai-chat-rollback-${message.id}`"
                      @click="rollback(message)"
                    >
                      <UIcon name="i-material-symbols-undo" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {{ rollbackLabel(message) }}
                    </button>
                  </div>
                  <p v-if="message.rollbackBlocked" class="mt-1 text-xs leading-5 text-amber-800" data-testid="ai-chat-rollback-stale">
                    {{ t('editor.ai_chat.rollback_stale') }}
                  </p>

                  <!--
                    What the assistant thinks might come next. Offers, not
                    questions: the turn is finished and nothing waits on these.

                    Only under the newest reply. The model returns its own
                    suggestions per turn, so a scrolled-back transcript used to
                    be a column of chips proposing next steps for a form that
                    had since moved on — and on a phone each set cost two lines
                    of a transcript owners had already objected to being long.

                    Clicking one fills the message box instead of sending it.
                    Every message costs the owner part of a monthly allowance,
                    and a chip that spent it on one click would make the
                    cheapest-looking control on screen the only one with a
                    price, so the send button — and the decision — stay where
                    they were.
                  -->
                  <div
                    v-if="followUpsFor(message).length"
                    class="mt-2.5 flex flex-wrap gap-1.5"
                    :data-testid="`ai-chat-follow-ups-${message.id}`"
                  >
                    <button
                      v-for="(followUp, followUpIndex) in followUpsFor(message)"
                      :key="followUpIndex"
                      type="button"
                      class="ai-chat-tap inline-flex items-center gap-1 rounded-full border border-ink-200 bg-white px-2.5 py-1 text-xs font-medium text-ink-600 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50"
                      :disabled="isRunning"
                      :data-testid="`ai-chat-follow-up-${message.id}-${followUpIndex}`"
                      @click="applyFollowUp(followUp)"
                    >{{ followUp.label }}</button>
                  </div>
                </div>
              </li>

              <!--
                Three tries on the same question, nothing to show for any of
                them. The conversation this feature came from ran to four in
                nine minutes against a setting that did not exist, and every one
                of them was charged.

                It sits in the transcript as one muted line, because the point
                is to be found by someone who is already looking for a way out —
                not to announce that they are failing. No colour, no panel, no
                dismiss: it is derived from the last three turns, so sending
                anything that works removes it, and there is no state to leave
                behind. Hidden while a turn is running, since the author is
                already trying again and does not need telling mid-attempt.
              -->
              <li
                v-if="repeatIntent && !isRunning"
                class="flex justify-start"
                data-testid="ai-chat-repeat-intent"
              >
                <p class="max-w-[85%] px-1 text-xs leading-5 text-ink-500">
                  <UIcon
                    name="i-heroicons-lifebuoy"
                    class="me-1 inline-block h-3.5 w-3.5 shrink-0 align-[-2px]"
                    aria-hidden="true"
                  />
                  <span>{{ t('editor.ai_chat.repeat_intent') }}</span>
                  {{ ' ' }}
                  <a
                    :href="repeatIntentMailto"
                    class="rounded-sm font-medium text-ink-700 underline decoration-ink-400 underline-offset-2 transition-colors hover:text-brand-700 hover:decoration-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                    data-testid="ai-chat-repeat-intent-support"
                  >{{ t('editor.ai_chat.repeat_intent_action') }}</a>
                </p>
              </li>

              <li v-if="isRunning" class="flex justify-start" data-testid="ai-chat-thinking">
                <div class="flex items-center gap-2 rounded-2xl bg-ink-50 px-3.5 py-2.5 text-sm text-ink-600">
                  <loader class="h-4 w-4 text-brand-500" />
                  <span>{{ thinkingLabel }}</span>
                </div>
              </li>
            </ul>
          </div>

          <!--
            Back to the newest reply.

            The transcript follows the conversation on its own, but it stops
            doing that the moment someone scrolls up to re-read what changed
            three turns ago — dragging them back down mid-sentence is worse
            than leaving them where they are. So it stays put and offers the
            way back instead, appearing only when it is needed.
          -->
          <div class="relative">
            <Transition
              enter-active-class="transition duration-150 ease-out"
              enter-from-class="translate-y-1 opacity-0"
              leave-active-class="transition duration-100 ease-in"
              leave-to-class="translate-y-1 opacity-0"
            >
              <button
                v-if="!isPinnedToLatest && messages.length"
                type="button"
                class="absolute inset-x-0 -top-11 z-10 mx-auto flex w-fit items-center gap-1.5 rounded-full border border-ink-200 bg-white/95 px-3 py-1.5 text-xs font-medium text-ink-700 shadow-md backdrop-blur transition-colors hover:border-brand-300 hover:text-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                data-testid="ai-chat-jump-latest"
                @click="scrollToLatest(true)"
              >
                <UIcon name="i-heroicons-arrow-down" class="h-3.5 w-3.5" aria-hidden="true" />
                {{ t('editor.ai_chat.jump_to_latest') }}
              </button>
            </Transition>
          </div>

          <!-- Composer -->
          <div class="shrink-0 border-t border-ink-100 bg-surface-sunken/60 px-4 py-3 sm:px-5">
            <!-- Out of allowance. The composer is replaced rather than merely
                 disabled: a text box you can type into and never send is a
                 worse answer than saying what happened and where to go. The
                 transcript above stays readable, and rollback stays available —
                 running out must not strand a change the author wants undone. -->
            <div
              v-if="isExhausted && !isRunning"
              class="flex flex-col items-center gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3.5 text-center"
              data-testid="ai-chat-exhausted"
            >
              <p class="text-sm font-semibold text-amber-900">{{ quotaExhaustedTitle }}</p>
              <p class="text-xs leading-5 text-amber-800">
                {{ quotaExhaustedBody }}
              </p>
              <UButton
                v-if="canUpgradeQuota"
                color="primary"
                size="sm"
                icon="i-heroicons-sparkles"
                data-testid="ai-chat-exhausted-upgrade"
                @click="requestUpgrade"
              >
                {{ t('ai_quota.exhausted_cta') }}
                <ProTag
                  v-if="aiUpgradePlan"
                  scenario="ai_generations"
                  :plan="aiUpgradePlan"
                  :allowed="false"
                  :interactive="false"
                />
              </UButton>
            </div>

            <template v-else>
              <!--
                One surface, not a text box with satellites.

                The composer used to be a two-row textarea with three 52px
                buttons standing beside it, which read as four separate controls
                that happened to be adjacent — and on a form editor where the
                assistant is the newest thing on screen, "which of these do I
                press" is a question it should never have raised. Everything
                that belongs to writing a message now lives inside one bordered
                object that takes the focus ring as a whole: the draft, whatever
                was attached to it, and the actions that send it.
              -->
              <form
                class="relative"
                @submit.prevent="send"
              >
                <!--
                  The block picker, floated over the transcript rather than
                  inserted above the box: opening it must not move the words
                  someone is in the middle of typing.
                -->
                <div
                  v-if="mentionOpen"
                  id="ai-chat-mentions"
                  class="absolute inset-x-0 bottom-full z-20 mb-2 max-h-56 overflow-y-auto rounded-xl border border-ink-200 bg-white p-1 shadow-lg"
                  role="listbox"
                  :aria-label="t('editor.ai_chat.mention_list_label')"
                  data-testid="ai-chat-mentions"
                >
                  <button
                    v-for="(block, index) in mentionCandidates"
                    :id="`ai-chat-mention-option-${block.id}`"
                    :key="block.id"
                    type="button"
                    role="option"
                    :aria-selected="index === mentionIndex"
                    class="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-sm transition-colors"
                    :class="index === mentionIndex ? 'bg-brand-50 text-brand-900' : 'text-ink-700 hover:bg-ink-50'"
                    :data-testid="`ai-chat-mention-${block.id}`"
                    @mousedown.prevent="chooseMention(block)"
                    @mousemove="mentionIndex = index"
                  >
                    <UIcon :name="block.icon" class="h-4 w-4 shrink-0 text-ink-400" aria-hidden="true" />
                    <span class="truncate">{{ block.name }}</span>
                    <span class="ms-auto shrink-0 text-[11px] text-ink-500">{{ block.typeLabel }}</span>
                  </button>
                </div>

                <div
                  class="ai-chat-composer rounded-2xl border bg-white shadow-sm transition-colors"
                  :class="composerTone"
                  data-testid="ai-chat-composer"
                >
                  <!--
                    Uploads live inside the message they are part of, above the
                    words written about them, because that is what they are:
                    attachments to this message rather than operations running
                    somewhere off to the side.
                  -->
                  <div v-if="attachments.items.value.length || attachmentRefusal" class="p-2 pb-0">
                    <AiAttachmentTray
                      :items="attachments.items.value"
                      :limit="attachments.limit.value"
                      :is-full="attachments.isFull.value"
                      :refusal="attachmentRefusal"
                      :target-plan="attachments.targetPlan.value"
                      @remove="removeAttachment"
                      @retry="attachments.retry"
                      @upgrade="requestUpgrade"
                    />
                    <DocumentConversionNote
                      v-if="attachments.items.value.length"
                      class="px-1 pb-2"
                      :limits="aiLimits?.document_conversion"
                    />
                  </div>

                  <!--
                    Tags, painted behind the words rather than listed under
                    them. The mirror carries only the pill backgrounds; every
                    glyph, the caret, the selection and the IME still belong to
                    the textarea sitting on top of it.

                    Both live inside one scrolling box, and neither scrolls on
                    its own. That is what keeps them aligned: a textarea that
                    scrolled internally would reserve a scrollbar out of its own
                    content width on Windows and Linux, the mirror beside it
                    would not, and from the first line that wrapped differently
                    every pill below would sit under the wrong words. One
                    scroller cannot disagree with itself.
                  -->
                  <div ref="fieldEl" class="ai-chat-field">
                    <div
                      ref="mirrorEl"
                      :dir="fieldDir(prompt)"
                      class="ai-chat-mirror"
                      aria-hidden="true"
                      data-testid="ai-chat-mirror"
                    ><span
                      v-for="(run, index) in promptRuns"
                      :key="index"
                      :class="run.mention ? 'ai-chat-mirror-tag' : ''"
                    >{{ run.text }}</span><span>{{ MIRROR_TAIL }}</span></div>

                    <label for="ai-chat-prompt" class="sr-only">{{ t('editor.ai_chat.prompt_label') }}</label>
                    <textarea
                      id="ai-chat-prompt"
                      ref="promptField"
                      v-model="prompt"
                      :dir="fieldDir(prompt)"
                      rows="1"
                      role="combobox"
                      aria-autocomplete="list"
                      aria-controls="ai-chat-mentions"
                      :aria-expanded="mentionOpen"
                      :aria-activedescendant="activeMentionOptionId"
                      :disabled="isRunning"
                      :aria-invalid="isPromptOverLimit || undefined"
                      :aria-describedby="promptDescribedBy"
                      :placeholder="t('editor.ai_chat.prompt_placeholder')"
                      class="ai-chat-textarea"
                      data-testid="ai-chat-prompt"
                      @keydown="onPromptKeydown"
                      @keyup="onPromptKeyup"
                      @input="onPromptInput"
                      @paste="onPromptPaste"
                      @click="syncMentionRange"
                      @blur="closeMentions"
                    />
                  </div>

                  <!--
                    Which words the editor read as tags, for anyone not reading
                    the colour behind them.

                    The pill is the signal for everyone else, and it is drawn as
                    a tinted box with its own outline rather than a colour alone
                    — but the mirror painting it is `aria-hidden` and its text is
                    transparent, so on its own it says nothing to a screen
                    reader. This line is the same fact in words. It replaced a
                    visible row of chips that said it to everybody, including
                    the people who could already see it.
                  -->
                  <p
                    v-if="mentions.length"
                    id="ai-chat-tags"
                    class="sr-only"
                    aria-live="polite"
                    data-testid="ai-chat-tags"
                  >{{ t('editor.ai_chat.tagged_label', { names: mentionNames }) }}</p>

                  <!--
                    The tools sit under the draft, inside the same surface, at
                    the size of tools. Attaching and tagging are occasional and
                    quiet; sending is the one thing every message ends with, so
                    it is the one filled control on the row and it sits at the
                    trailing edge where the sentence ends.
                  -->
                  <div class="flex items-center gap-0.5 px-2 pb-2 pt-0.5">
                    <button
                      v-if="formFields.length"
                      type="button"
                      class="ai-chat-tool"
                      :disabled="isRunning"
                      :aria-label="t('editor.ai_chat.mention_button')"
                      :title="t('editor.ai_chat.mention_button')"
                      data-testid="ai-chat-mention-trigger"
                      @mousedown.prevent
                      @click="toggleMentionPicker"
                    >
                      <UIcon name="i-heroicons-at-symbol" class="h-[18px] w-[18px]" aria-hidden="true" />
                    </button>
                    <input
                      ref="fileInput"
                      type="file"
                      multiple
                      :accept="attachments.accept"
                      class="sr-only"
                      tabindex="-1"
                      aria-hidden="true"
                      data-testid="ai-chat-file-input"
                      @change="pickFiles"
                    >
                    <button
                      type="button"
                      class="ai-chat-tool"
                      :disabled="isRunning || attachments.isFull.value"
                      :aria-label="t('editor.ai_chat.document.attach')"
                      :title="t('editor.ai_chat.document.attach')"
                      data-testid="ai-chat-document-button"
                      @click="fileInput?.click()"
                    >
                      <UIcon name="i-heroicons-paper-clip" class="h-[18px] w-[18px]" aria-hidden="true" />
                    </button>

                    <span class="ms-auto flex items-center gap-2.5">
                      <span
                        v-if="promptLength"
                        class="hidden text-[11px] tabular-nums sm:inline"
                        :class="isPromptOverLimit ? 'font-medium text-red-600' : 'text-ink-500'"
                        data-testid="ai-chat-prompt-count"
                      >{{ promptCounter }}</span>

                      <!--
                        What is left of the month's allowance, beside the button
                        that spends it.

                        It used to sit in a row of small print under the box,
                        alongside a keyboard hint and an underlined support
                        link — three unrelated facts competing at 11px, which is
                        the part of this panel that read as unfinished. Next to
                        send it is where the cost is, which is the only place
                        it was ever doing any work.

                        Two things are said twice on purpose.

                        The ratio is a compact figure and nothing more: "3/20"
                        beside a send button tells a screen-reader user nothing,
                        and `title` on a bare span is not a reliable accessible
                        name. So the figure is hidden from the tree and the
                        sentence is given to it directly. `title` stays for a
                        pointer, and is not load-bearing — it never appears on a
                        phone, which is where this panel is hardest to read.

                        And when the allowance is nearly gone the figure gives
                        way to words. Amber was carrying that alone, which is
                        colour as the only channel: an owner who cannot separate
                        those two greys sees the same "3/20" whether they have
                        three left or thirteen. Words are the channel that does
                        not depend on the eye, and they are also the only version
                        of this a non-technical owner reads correctly on a phone,
                        where no tooltip exists to explain a ratio.
                      -->
                      <span
                        v-if="hasQuotaFigure && (!contractWorkspace || isLowQuota)"
                        class="text-[11px] tabular-nums"
                        :class="isLowQuota ? 'font-semibold text-amber-700' : 'text-ink-500'"
                        :title="quotaSentence"
                        data-testid="ai-chat-quota"
                      >
                        <span aria-hidden="true">{{ isLowQuota ? quotaShort : `${remaining}/${quota.limit}` }}</span>
                        <span class="sr-only">{{ quotaSentence }}</span>
                      </span>

                      <UButton
                        v-if="isRunning"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        icon="i-heroicons-stop"
                        :label="t('editor.ai_chat.stop')"
                        class="shrink-0"
                        data-testid="ai-chat-stop"
                        @click="stop"
                      />
                      <button
                        v-else
                        type="submit"
                        class="ai-chat-send"
                        :disabled="!hasPrompt"
                        :aria-label="t('editor.ai_chat.send')"
                        :title="t('editor.ai_chat.send')"
                        data-testid="ai-chat-send"
                      >
                        <UIcon name="i-heroicons-paper-airplane" class="ai-chat-send-icon h-[18px] w-[18px]" aria-hidden="true" />
                      </button>
                    </span>
                  </div>
                </div>
              </form>
            </template>

            <!--
              Only ever shown for a pasted instruction: the ceiling is far
              beyond anything typed into a two-row box. Names the overshoot so
              the fix is an edit rather than a search.
            -->
            <p
              v-if="isPromptOverLimit"
              id="ai-chat-prompt-over-limit"
              class="mt-2 flex items-start gap-1.5 rounded-lg bg-red-50 px-2.5 py-1.5 text-xs leading-5 text-red-700"
              role="alert"
              data-testid="ai-chat-prompt-over-limit"
            >
              <UIcon name="i-heroicons-exclamation-triangle" class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{{ t('editor.ai_chat.prompt_over_limit', { count: promptOverBy.toLocaleString() }) }}</span>
            </p>

            <!--
              One line under the box, carrying one thing.

              It used to carry four at 11px — a keyboard hint, an "@" hint, an
              underlined support link and the remaining allowance — in two
              alignments, and it was the part of this panel that read as
              unfinished next to any chat product an owner has used. The
              allowance has moved beside the send button that spends it, the
              "@" hint went when the trigger became a labelled button, and what
              is left alternates rather than accumulates: the keyboard hint
              until the first message is sent, and the way out to a human after
              it.

              They never both apply. Before a conversation exists there is
              nothing to escape from, and by the time there is, nobody needs
              telling what Enter does.

              ink-500, not ink-400: `css/tokens.css` calls ink-400 a non-text
              tone at 2.7:1 on white, and this is 11px type.
            -->
            <!--
              The way out.

              An assistant that answers confidently and wrongly leaves an author
              with nowhere to go — the incident this came from was four
              rephrasings of the same question in nine minutes, against a
              setting that did not exist.

              It carries the form with it so nobody has to explain which one
              they mean, and it makes no judgement about how the conversation is
              going, which is why it can afford to always be there once one has
              started. The transcript raises the same offer unprompted after
              three turns go nowhere on one subject, and that one arrives
              carrying the question. Two doors to the same room, on purpose.

              Also shown on an exhausted allowance, where the composer is gone
              and the only other offer is to upgrade. Being asked to pay more
              for the thing that has not worked should not be the only door in
              the room.
            -->
            <p
              v-if="messages.length || isExhausted"
              class="mt-2 text-[11px] leading-5 text-ink-500"
            >
              <a
                :href="supportMailto"
                class="-mx-1 inline-flex items-center gap-1 rounded-md px-1 transition-colors hover:text-ink-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                data-testid="ai-chat-support"
              >
                <UIcon name="i-heroicons-lifebuoy" class="h-3 w-3" aria-hidden="true" />
                {{ t('editor.ai_chat.support_hint') }}
              </a>
            </p>
            <!-- Hidden on a phone, which has neither key, and was being told to
                 press Shift and Enter on a device that offers neither. -->
            <p
              v-else
              class="mt-2 hidden text-[11px] leading-5 text-ink-500 sm:block"
            >{{ t('editor.ai_chat.shortcut_hint') }}</p>
          </div>
          </div>
        </template>
      </div>
    </template>
  </UModal>
</template>

<script setup>
/**
 * Formy: "chat with your form".
 *
 * A conversation that edits the form open in the editor — adding, removing,
 * reconfiguring and reordering blocks — rather than generating a new one. Three
 * things make that safe enough to hand a language model:
 *
 *  1. **The editor is locked while a turn runs.** An answer is computed against
 *     the form as it was when the message was sent, so an edit made in the
 *     meantime would be silently overwritten when the new block list lands.
 *  2. **Every turn that changed something keeps the block list it replaced.**
 *     Rollback restores that snapshot exactly, rather than walking the undo
 *     stack, which by then may have other steps on top of it.
 *  3. **Nothing is saved by the turn itself.** The change lands in the editor's
 *     working copy like any manual edit and follows the same autosave path, so
 *     the usual undo/redo still applies on top.
 */
import { handlePlanLimitError, openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import ProTag from '~/components/app/ProTag.vue'
import { minimumTierForPlanLimit } from '~/lib/plan/limit-gates'
import AiAttachmentTray from '~/components/pages/forms/create/AiAttachmentTray.vue'
import DocumentConversionNote from '~/components/pages/forms/create/DocumentConversionNote.vue'
import AiChatPrefillLinkCard from '~/components/open/forms/components/form-components/AiChatPrefillLinkCard.vue'
import AiChatBatchFillCard from '~/components/open/forms/components/form-components/AiChatBatchFillCard.vue'
import AiChatSigningRoundCard from '~/components/open/forms/components/form-components/AiChatSigningRoundCard.vue'
import AiChatRequestCard from '~/components/open/forms/components/form-components/AiChatRequestCard.vue'
import { useAiAttachments } from '~/composables/forms/useAiAttachments'
import { useAiFormChat } from '~/composables/forms/useAiFormChat'
import { useAiPromptLimits } from '~/composables/forms/useAiPromptLimits'
import { contractQuotaRefusal, useAiQuota } from '~/composables/forms/useAiQuota'
import { useAiQuotaText } from '~/composables/forms/useAiQuotaText'
import EnterpriseUsageChip from '~/components/enterprise/EnterpriseUsageChip.vue'
import { useFormIntegrations } from '~/composables/query/forms/useFormIntegrations'
import { buildConfirmation, CONFIRM_REASON_DATA_LOSS } from '~/lib/forms/ai-chat-confirmation'
import { highlightMentions, MIRROR_TAIL } from '~/lib/forms/ai-chat-highlight'
import { fieldDir } from '~/lib/bidi.js'
import { detectRepeatIntent } from '~/lib/forms/ai-chat-repeat-intent'
import { loadTranscript, saveTranscript } from '~/lib/forms/ai-chat-transcript'
import { formsApi } from '~/api/forms'
import { signingApi } from '~/api/signing'
import {
  chatSigningProblem,
  editorProposals,
  sameSigningRound,
  signingRoundFrom,
  signingRoundPayload,
} from '~/lib/forms/ai-chat-signing-round'
import { hasFormDefinitionRevision, reconcileRelatedDefinition, snapshotFormDefinition } from '~/lib/forms/definition-revision'
import {
  alreadyConnected,
  chatRequestProblem,
  CONNECT_ACTION,
  lifecycleChanges,
  NUMBERING_ACTION,
  requestsFrom,
} from '~/lib/forms/ai-chat-requests'
import { isFormRevisionFailure } from '~/lib/forms/form-save-errors'
import {
  canApplyChatResult,
  captureChatFormState,
  visibleChatChanges,
  chatOutcomeHistory,
  chatOutcomeReasonKey,
  chatPrefillProblem,
  normalizeChatAnswer,
  PREFILL_LOCK_NOTICE_CODES,
  sameCapturedChatState,
  sameChatFormState,
} from '~/lib/forms/ai-chat-result'
import { applyChatSettings, mergeChatSettings } from '~/lib/forms/ai-chat-settings'
import { fieldLimitOverage } from '~/lib/forms/block-plan-gates'
import { applyPresentationStyle } from '~/lib/forms/presentation-style'
import {
  activeMentionQuery,
  matchMentionCandidates,
  resolveMentions,
  mentionedBlockIds,
  insertMention,
  removeMention,
  withUniqueNames,
  MENTION_TRIGGER,
} from '~/lib/forms/field-mentions'
import { readableServerMessage } from '~/lib/server-message'
import { applyAutoNumbering } from '~/lib/forms/auto-number-apply'
import blocksTypes from '~/data/blocks_types.json'

const props = defineProps({
  open: {
    type: Boolean,
    default: false,
  },
})

// `request-publish`: the owner confirmed publishing a draft, which the
// editor's own publish button carries out, with every question it asks.
const emit = defineEmits(['update:open', 'request-publish'])

// How much of the conversation travels with the next turn. Matches the API's
// own cap, so the request is never rejected for a history the modal built.
const MAX_HISTORY_TURNS = 10

// The same literal FormEditorErrorHandler uses. The server resolves its own
// copy from `formy.support_email` with an identical fallback, and reaching for
// it here would cost a round trip to build a `mailto:`.
const SUPPORT_EMAIL = 'support@formy.co.il'

const { t, te, locale } = useI18n()
const { isRtl } = useAppDirection()
const workingFormStore = useWorkingFormStore()
const { content: form } = storeToRefs(workingFormStore)
const currentWorkspace = useCurrentWorkspace().current
// The workspace the form lives in. Inside an organisation's workspace its
// contract, not the author's own plan, decides what AI may do and pays for it.
const aiWorkspaceId = computed(() => form.value?.workspace_id || currentWorkspace.value?.id || null)
const { logEvent } = useAmplitude()
const chat = useAiFormChat()
const promptLimits = useAiPromptLimits()

const prompt = ref('')
const promptField = ref(null)
const fieldEl = ref(null)
const mirrorEl = ref(null)
const transcriptEl = ref(null)
const fileInput = ref(null)
// Founding request per form: absent while unread, 'loading' in flight, then
// the origin itself or null when the form was built by hand. Cached rather
// than merely marked, because restoring a transcript replaces the messages
// wholesale - switching away and back has to put the brief back without
// reading it again.
const originCache = new Map()
/**
 * The files travelling with the message being written.
 *
 * The same composable the create composer uses, so a scan behaves identically
 * in both places: staged on pick, refused at the picker for the same reasons,
 * and read inside the one call that edits the form. Before this the chat read
 * a single document in a call of its own, wrote a paragraph describing it into
 * the box, and sent that paragraph - so the model edited the form from a
 * description of a page rather than from the page.
 */
const attachments = useAiAttachments({ workspaceId: () => aiWorkspaceId.value })
const attachmentRefusal = ref(null)

const messages = ref([])
/**
 * Whether the transcript is sitting at the newest message.
 *
 * Auto-scrolling is right when someone is following the conversation and
 * actively wrong when they have scrolled up to re-read a change list: yanking
 * them back to the bottom mid-sentence loses their place for no reason. So the
 * scroll follows only while they are already at the end, and offers a way back
 * otherwise.
 */
const isPinnedToLatest = ref(true)
const isDropTarget = ref(false)
// Nested elements fire `dragleave` as the pointer crosses them, so the overlay
// is closed on a count reaching zero rather than on the first leave — otherwise
// it flickers off the instant the pointer moves over the transcript inside it.
let dragDepth = 0
/**
 * The half-typed `@…` under the caret, and which suggestion is highlighted.
 *
 * There is deliberately no separate list of "selected" blocks: the draft text
 * *is* the selection. A tag survives being saved to storage, being edited by
 * hand, and being pasted somewhere else, because it is only ever characters.
 */
const mentionRange = ref(null)
const mentionIndex = ref(0)
/**
 * Which turns have had their change list opened.
 *
 * Held here rather than on the message so it stays out of the persisted
 * transcript and out of the payload sent to the server — it is a property of
 * how someone is reading the panel right now, not of the conversation.
 */
const expandedChanges = ref(new Set())

let messageSeq = 0
// Newest turn wins. A stopped turn's request can still be in flight, so its
// handlers must be able to tell that they no longer speak for the modal.
let activeTurn = 0
// Whether the turn in flight carries files, which is what makes a wait of
// minutes normal rather than a hang.
const turnHasFiles = ref(false)

const isOpen = computed({
  get: () => props.open,
  set: (value) => emit('update:open', value),
})
let previousFocus = import.meta.client ? document.activeElement : null

function restoreFocus(event) {
  event.preventDefault()
  if (!import.meta.client) return

  const active = document.activeElement
  const chatHasFocus = active?.closest('[role="dialog"]')?.querySelector('.ai-chat')
  // Reviewing a field or opening another dialog may already have moved focus.
  if (active?.isConnected && active !== document.body && !chatHasFocus) return
  if (previousFocus?.isConnected && typeof previousFocus.focus === 'function') {
    previousFocus.focus({ preventScroll: true })
  }
}

const isRunning = chat.isRunning
const {
  quota,
  remaining,
  isContract,
  isExhausted,
  limits: aiLimits,
  refresh: refreshQuota,
} = useAiQuota({ workspaceId: aiWorkspaceId })
const {
  isContract: isContractQuota,
  hasFigure: hasQuotaFigure,
  remainingSentence: contractQuotaSentence,
  remainingShort: quotaShort,
  exhaustedTitle: quotaExhaustedTitle,
  exhaustedBody: quotaExhaustedBody,
  canUpgrade: canUpgradeQuota,
} = useAiQuotaText({ quota, remaining, isContract })
// The whole fact, for a screen reader and a pointer: an author's own monthly
// allowance in this composer's words, an organisation's pool in the shared ones.
const quotaSentence = computed(() => (isContractQuota.value || !quota.value
  ? contractQuotaSentence.value
  : t('ai_quota.remaining', { remaining: remaining.value, limit: quota.value.limit }, remaining.value ?? 0)))
// The picker starts on the Free tier's ceilings, because it has to work before
// any request has been made. A paid account told it may attach three when it
// may attach eight would blame the product for a limit it does not have.
watch(aiLimits, value => attachments.applyLimits(value), { immediate: true })
// The emails a turn set up are written server-side, so the only thing left for
// the client to do about them is stop trusting the copies it already holds.
const { invalidateIntegrations, invalidateEmailFieldStatuses } = useFormIntegrations()
const aiUpgradePlan = computed(() => quota.value?.target_plan || minimumTierForPlanLimit(
  'ai_generations_per_month',
  Number(quota.value?.used ?? quota.value?.limit ?? 0) + 1,
  { currentTier: currentWorkspace.value?.plan_tier },
))

/**
 * When the allowance stops being background information.
 *
 * Typed rather than truthy. `remaining` is `null` on an unmetered tier and on a
 * payload that arrived without the field, and `null <= 3` is `true` in
 * JavaScript — so the loosely-written version showed an owner with no limit at
 * all the styling and wording of someone about to run out.
 */
const isLowQuota = computed(() => (isContractQuota.value
  // A pool of thousands is low at the contract's own warning line, not at 3.
  ? Number(quota.value?.percent) >= 80
  : typeof remaining.value === 'number' && remaining.value <= 3))

// The header's meter, once the usage read has said a contract covers this
// workspace. While it is in sight the composer repeats the figure only when it
// has become news.
const contractWorkspace = computed(() => (isContractQuota.value && aiWorkspaceId.value
  ? { id: aiWorkspaceId.value, enterprise: true }
  : null))

// `quotaSentence` is the whole fact, for assistive technology and for a
// pointer. `quotaShort` is the same fact at the width of a composer row, only
// rendered near the end, where saying it in words is the point: the full
// sentence names the limit too, which is one number more than fits beside a
// send button on a phone. Both come from `useAiQuotaText` above.
const canUseAi = computed(() => Boolean(currentWorkspace.value?.features?.ai_generation))
const promptOverBy = computed(() => promptLimits.overBy(prompt.value))
const isPromptOverLimit = computed(() => promptOverBy.value > 0)
// Files alone are a message. Dropping three scans on the conversation says
// "these" as plainly as a sentence would, and refusing to send until one is
// typed asks the author to narrate what they just handed over. Not while one
// is still uploading, though: sending then would send an id the server has
// nothing behind.
const hasPrompt = computed(() => (
  (Boolean(prompt.value.trim()) || attachments.ids.value.length > 0)
  && !isPromptOverLimit.value
  && !attachments.isUploading.value
))
const promptLength = computed(() => prompt.value.length)

/**
 * A character count, shown only once it could plausibly matter.
 *
 * The ceiling exists for pasted specifications and is unreachable by hand, so a
 * counter running from the first keystroke would be pure noise on every
 * ordinary message. It appears near the limit — where it is the difference
 * between "why was my paste cut" and a number to trim against — and turns red
 * past it.
 */
const promptCounter = computed(() => {
  if (isPromptOverLimit.value) return `−${promptOverBy.value.toLocaleString()}`
  if (!promptLimits.isNearLimit(prompt.value)) return ''

  return `${promptLength.value.toLocaleString()} / ${promptLimits.AI_PROMPT_MAX_LENGTH.toLocaleString()}`
})

/**
 * The composer's own border, which is the focus ring for everything inside it.
 *
 * The textarea has no border of its own any more: it, the attachment and the
 * tool row are one object, so the object takes the state. `focus-within` rather
 * than `focus` because the focus may legitimately be on the paperclip.
 */
const composerTone = computed(() => (isPromptOverLimit.value
  ? 'border-red-400 ring-2 ring-red-500/15'
  : 'border-ink-200 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/15'))

/** The draft, split so the mirror behind it can draw the tags as tags. */
const promptRuns = computed(() => highlightMentions(prompt.value, formFields.value))
// Raw value, not a ref — `useFeatureFlag` reads the flag once, matching how
// `PresentationStyleSwitch` passes it into the same helper.
const autoNextEnabled = useFeatureFlag('upstream_v2.auto_next', false)
const billingEnabled = useFeatureFlag('billing.enabled')
const planMatrix = useFeatureFlag('plans')

/**
 * Whether removing a block would take answers with it.
 *
 * This is the whole difference between an edit that can be undone and one that
 * cannot: on a draft the transcript's rollback is a complete remedy, while on a
 * form with responses the answers held by a deleted block do not come back.
 * Only the second is worth interrupting the author for.
 */
const hasSubmissions = computed(() => Number(form.value?.submissions_count || 0) > 0)

/**
 * What a persisted conversation is filed under.
 *
 * Null until the form's first save. A conversation held before then is kept in
 * memory only — there is no stable identity to file it against, and guessing
 * one would risk showing it inside a different unsaved form.
 */
const formId = computed(() => form.value?.id ?? null)

/**
 * The starting points offered before the first message.
 *
 * The last one is not an edit. The assistant answers questions about Formy as
 * well as changing forms, and an owner who does not know that asks the same
 * question four times somewhere else — which is exactly what happened. A chip
 * is the cheapest way to say so, because it demonstrates the capability
 * instead of describing it.
 */
const ideas = computed(() => ['add_field', 'required', 'reorder', 'polish', 'how_to'].map(key => ({
  key,
  label: t(`editor.ai_chat.ideas.${key}.label`),
  prompt: t(`editor.ai_chat.ideas.${key}.prompt`),
})))

/**
 * What to offer after a turn when the model offered nothing.
 *
 * `follow_ups` is asked for in the schema and described in the prompt, and the
 * model still omits it most of the time — it is the field with the least
 * bearing on the answer, so it is the first thing dropped under pressure. That
 * is a model-variance problem, and the wrong place to solve it is the prompt:
 * more instruction buys a few points of compliance and no guarantee.
 *
 * So the floor is set here instead. An owner who has just watched a change land
 * and does not know what to type next is the single most common way this
 * conversation ends, and a generic suggestion they can click is worth far more
 * than an empty space that is occasionally filled well.
 *
 * Only the newest reply carries them, so the transcript does not turn into a
 * column of identical chips, and only when the turn actually settled: a failure
 * needs a retry, not a change of subject, and an open confirmation needs a
 * decision.
 *
 * One of the three is `how_to`, and it is here for a different reason than the
 * other two.
 *
 * That this assistant answers questions about Formy — and does not only edit
 * forms — is said in exactly two places, and both of them are the empty state:
 * the sentence above the chips, and the `how_to` chip beside them. The
 * transcript is persisted per form and restored on mount, so the empty state is
 * shown once in the lifetime of a form's conversation and then never again. An
 * owner who opens the panel on a reloaded page sees a wall of edits and a box
 * whose placeholder asks for another one.
 *
 * That is the incident this work came from, in miniature: the capability was
 * real, and the owner asked the same question four times somewhere else because
 * nothing on screen said it was there. So the lesson has to recur, and the
 * follow-up row is the only surface that recurs without costing vertical space
 * or reopening the composer footer, which is deliberately down to one line.
 *
 * It displaces `reorder` rather than joining it. The row wraps rather than
 * scrolls, so a fourth chip would still be reachable — but on a phone three
 * already take two lines, and every line here pushes the composer further down
 * a screen an owner has already objected to being pushed. Two edit ideas and
 * the capability is the most that earns its height. (Measured: chips one and
 * two fill a 290px bubble on their own, so the third wraps whichever it is —
 * this change costs no line it was not already costing.)
 *
 * For a returning owner this set is not a fallback but the only outcome:
 * `serializeMessage` drops `followUps` on purpose, so a restored turn can never
 * carry the model's own. The population that has lost the empty state is
 * therefore exactly the population that always sees this chip.
 */
const FALLBACK_FOLLOW_UPS = ['add_field', 'required', 'how_to']

function followUpsFor(message) {
  // Only under the newest reply. The model returns suggestions per turn, so
  // every finished turn used to keep its own row of chips — a scrolled-back
  // transcript became a column of offers about a form that had since moved on,
  // and each row cost two lines on a phone.
  const isNewest = message === messages.value[messages.value.length - 1]
  const settled = message.role === 'assistant' && !message.failed && !message.confirmation && !message.signingRound
    && !message.requests?.length

  if (!isNewest || !settled || messages.value.length === 0) return []

  if (message.followUps?.length) return message.followUps

  // Named, not sliced: a slice would couple this set to the display order of
  // `ideas`, and reordering the empty-state chips would silently change what a
  // finished turn offers.
  return FALLBACK_FOLLOW_UPS
    .map(key => ideas.value.find(idea => idea.key === key))
    .filter(Boolean)
    .map(idea => ({ label: idea.label, prompt: idea.prompt }))
}

/**
 * The blocks the author can point the assistant at. Layout blocks are included:
 * "move the divider above the address" is a perfectly ordinary request.
 */
const formFields = computed(() => withUniqueNames((form.value?.properties || [])
  .filter(field => field && field.id)
  .map(field => ({
    id: field.id,
    // Trimmed, because a label typed with a stray trailing space would be
    // written into the sentence as "@Name " and then fail to resolve as soon
    // as another word followed it.
    name: String(field.name ?? '').trim() || t('editor.ai_chat.untitled_block'),
    typeLabel: blocksTypes[field.type]?.title || field.type,
    icon: blocksTypes[field.type]?.icon || 'i-heroicons-square-3-stack-3d',
  }))))

/**
 * The tags the draft currently resolves to.
 *
 * Recomputed from the text on every keystroke rather than tracked as the author
 * clicks, so a tag whose block has since been deleted simply stops resolving.
 * The words stay in the sentence — quietly rewriting someone's message would be
 * worse than letting a stale name read as ordinary prose — but nothing is sent
 * pointing at a block that is no longer in the form.
 */
const mentions = computed(() => resolveMentions(prompt.value, formFields.value))

/** The tagged block names, for the line that says them rather than shows them. */
const mentionNames = computed(() => mentions.value.map(mention => mention.name).join(', '))

/**
 * What describes the message box, when anything does.
 *
 * The tag line is included so a screen reader hearing the field also hears
 * which words in it the editor resolved to blocks — the pill behind them is
 * the same fact, and it is not one a screen reader can read.
 */
const promptDescribedBy = computed(() => [
  isPromptOverLimit.value ? 'ai-chat-prompt-over-limit' : null,
  mentions.value.length ? 'ai-chat-tags' : null,
].filter(Boolean).join(' ') || undefined)

/**
 * A prefilled message to support, carrying the form with it.
 *
 * Support's first two questions are always "which form" and "what were you
 * trying to do", and an author who has just failed to get an answer is the
 * least able to supply either. Both are filled in here — the name, the link,
 * and a heading to write under — so the mail opens ready to send.
 *
 * The title is cut short first. A title may be 255 characters, and Hebrew
 * percent-encodes to nine characters each, so a maximal one produces a 3,600
 * character `mailto:` — past the ~2,000 where Outlook and several Windows
 * handlers truncate. What they would drop is the tail, and the tail is the
 * link: the one part support cannot reconstruct. Eighty characters still names
 * the form recognisably and keeps the worst case comfortably inside every
 * client's limit.
 */
const MAX_TITLE_IN_MAIL = 80

/**
 * The unresolved question is quoted into the mail too, when there is one.
 *
 * Capped for the same reason the title is, and more tightly, because it arrives
 * on top of a URL that has to survive. Two hundred characters is enough for
 * support to recognise the ask; the author still has the full text in the
 * transcript behind them, and the link goes straight to it.
 */
const MAX_QUESTION_IN_MAIL = 200

function clip(text, limit) {
  const value = String(text || '').trim()

  return value.length > limit ? `${value.slice(0, limit - 1).trimEnd()}…` : value
}

function buildSupportMailto(question = '') {
  const title = clip(form.value?.title, MAX_TITLE_IN_MAIL)
  const url = typeof window === 'undefined' ? '' : window.location.href
  const asked = clip(question, MAX_QUESTION_IN_MAIL)
  const subject = t('editor.ai_chat.support_subject', { form: title })
  const body = asked
    ? t('editor.ai_chat.support_body_asked', { form: title, url, question: asked })
    : t('editor.ai_chat.support_body', { form: title, url })

  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

const supportMailto = computed(() => buildSupportMailto())

/**
 * Whether the author has asked the same thing three times and got nowhere.
 *
 * Derived rather than stored, which is what makes it safe to show at all: it
 * appears when the pattern is true and vanishes the moment a turn lands, so it
 * cannot linger past the situation that produced it or be shown twice for the
 * same run. There is nothing to dismiss and nothing to reset.
 */
const repeatIntent = computed(() => detectRepeatIntent(messages.value))

const repeatIntentMailto = computed(() => buildSupportMailto(repeatIntent.value?.question))

// Reported once per run rather than on every recompute. Without this the
// counter would tick on unrelated re-renders and the number would mean nothing.
// The incident this came from was visible in real time and nobody was watching;
// a metric that cannot be trusted is no better than not watching.
let reportedRepeatIntent = 0
watch(() => repeatIntent.value?.asks ?? 0, (asks) => {
  if (asks <= reportedRepeatIntent) return
  reportedRepeatIntent = asks
  logEvent('ai_chat_repeat_intent', {
    asks,
    core: repeatIntent.value?.core?.join(',') ?? '',
  })
})

const mentionCandidates = computed(() => (
  mentionRange.value ? matchMentionCandidates(formFields.value, mentionRange.value.query) : []
))

// Nothing matching means the author is writing prose that happens to contain an
// "@", not choosing a block. Closing on its own is what keeps the trigger from
// getting in the way of an email address or a price.
const mentionOpen = computed(() => mentionCandidates.value.length > 0)

const activeMentionOptionId = computed(() => {
  const block = mentionCandidates.value[mentionIndex.value]
  return mentionOpen.value && block ? `ai-chat-mention-option-${block.id}` : undefined
})

const formFieldIds = computed(() => new Set(formFields.value.map(field => field.id)))

// A block can disappear while its name is still written in the draft — the
// assistant's own turn may have deleted it, or the author may have. Nothing
// needs pruning, because `mentions` resolves against the form as it is now, but
// a highlighted suggestion for a block that just vanished would be a live
// mistake, so the open list is dismissed.
watch(formFieldIds, () => {
  if (mentionRange.value) mentionIndex.value = 0
})

/**
 * What the wait says about itself.
 *
 * Silent at first, because a counter that starts at "1 שניות" reads as slower
 * than nothing at all. Then the elapsed time, which is the only honest thing
 * there is to say — the server reports "processing" until the instant it
 * reports a result, so there is no real progress to draw.
 *
 * Past fifteen seconds it says *why*. The assistant now reasons before it
 * answers, which is what stopped it doing one small thing when asked for ten,
 * and it costs seconds an owner would otherwise read as a fault. Naming the
 * trade is cheaper than letting them wonder.
 */
const thinkingLabel = computed(() => {
  const seconds = chat.elapsedSeconds.value

  // A turn with files may be copying a long form from them, which is minutes
  // rather than seconds. Saying so is what keeps the owner from stopping a
  // turn that is working, or reading the wait as a hang.
  if (seconds >= 15 && turnHasFiles.value) return t('editor.ai_chat.thinking_files', { seconds })
  if (seconds >= 15) return t('editor.ai_chat.thinking_long', { seconds })
  if (seconds >= 4) return t('editor.ai_chat.thinking_elapsed', { seconds })

  return t('editor.ai_chat.thinking')
})

/**
 * What travels back to the model as context. Trimmed to the recent turns and to
 * role/content.
 *
 * A turn the author rolled back is rewritten rather than dropped: leaving its
 * summary intact would have the next turn reasoning about a change that is no
 * longer in the form, while removing it entirely would leave the request that
 * prompted it looking unanswered.
 */
const history = computed(() => {
  const usable = messages.value.filter(message => !message.failed && (message.content || message.attachments?.length))
  const recent = usable.slice(-MAX_HISTORY_TURNS)
  // The request the form was built from is pinned rather than windowed. It is
  // the only message that says what the form is *for*, and on the eleventh
  // turn - which is exactly when an assistant starts drifting from the brief -
  // it is the first thing a plain window would drop. It takes the oldest
  // windowed slot rather than an extra one, because the API rejects a history
  // longer than MAX_HISTORY_TURNS outright.
  const origin = usable.find(message => message.origin)
  if (origin && !recent.includes(origin)) {
    if (recent.length >= MAX_HISTORY_TURNS) recent.shift()
    recent.unshift(origin)
  }

  return recent.map(message => ({
    role: message.role,
    content: historyContent(message).slice(0, 2000),
  }))
})

/**
 * What a past turn says to the next one.
 *
 * A summary is written before the owner has answered, so on its own it always
 * overstates: "צריך את האישור שלכם" reads as still open long after it was
 * refused. Left uncorrected the next turn reasons about a form state that never
 * happened — which is the whole failure this confirmation step exists to end,
 * reappearing one message later.
 */
function historyContent(message) {
  const ledger = chatOutcomeHistory(message)
  // The files are gone by now - read once, then deleted - so what carries
  // forward is that they existed and what they were called. A later "add the
  // field from the second page" is otherwise answered with no idea there ever
  // was a second page.
  let content = message.attachments?.length
    ? [message.content, t('editor.ai_chat.document.history_attachments', { names: message.attachments.join(', ') })].filter(Boolean).join('\n')
    : message.content
  // Precedence, not preference: undoing the turn retracts the outcome too.
  if (message.rolledBack) {
    content = t('editor.ai_chat.history_reverted', { summary: content })
  } else {
    const status = message.confirmation?.status
    if (status === 'applied') {
      content = t('editor.ai_chat.history_confirmed', { summary: content })
    } else if (status === 'declined' || status === 'expired') {
      content = t(message.applicationStatus === 'applied'
        ? 'editor.ai_chat.history_partially_declined'
        : 'editor.ai_chat.history_declined', { summary: content })
    }
  }

  // Reserve room for a mixed turn's answer inside the 2,000-character history budget.
  const answer = normalizeChatAnswer(message.answer)
  if (answer && answer !== message.content?.trim()) {
    return [ledger.slice(0, 1000), `Informational answer: ${answer}`, content].filter(Boolean).join('\n')
  }

  // Put outcomes first so a long model summary cannot clip away the actual result.
  return ledger ? `${ledger}\n${content}` : content
}

/**
 * Above this many edits, the list folds behind its own count.
 *
 * The list is now the substance of a reply rather than a footnote under it —
 * the model's own sentence is suppressed on turns that edited the form,
 * because the server sends a fixed string there. Folding at three hid the only
 * thing a short turn had to say, which is how two different edits came to look
 * like the same reply. Five lines still read at a glance; a contact form's
 * eleven do not.
 */
const CHANGE_SUMMARY_THRESHOLD = 5

function isChangesExpanded(message) {
  return message.changes.length <= CHANGE_SUMMARY_THRESHOLD || expandedChanges.value.has(message.id)
}

function toggleChanges(message) {
  // Reassigned rather than mutated: a `Set` mutation is not a reactive write.
  const next = new Set(expandedChanges.value)
  if (next.has(message.id)) next.delete(message.id)
  else next.add(message.id)
  expandedChanges.value = next
}

function pushMessage(message) {
  messageSeq += 1
  messages.value.push({ id: messageSeq, ...message })
  scrollToLatest()
}

/**
 * How close to the bottom still counts as "following the conversation".
 *
 * Not zero: a reply that lands while the view is a few pixels short of the
 * end would otherwise stop the transcript following, and nothing on screen
 * would explain why it had. Roughly one line of text.
 */
const PIN_TOLERANCE_PX = 24

function onTranscriptScroll() {
  const el = transcriptEl.value
  if (!el) return

  isPinnedToLatest.value = el.scrollHeight - el.scrollTop - el.clientHeight <= PIN_TOLERANCE_PX
}

/**
 * Follow the conversation down — unless the reader has deliberately gone up.
 *
 * `force` is for the button that offers to bring them back, which is the one
 * case where moving the view is what was asked for.
 */
function scrollToLatest(force = false) {
  if (!force && !isPinnedToLatest.value) return

  nextTick(() => {
    const el = transcriptEl.value
    if (!el) return
    el.scrollTop = el.scrollHeight
    isPinnedToLatest.value = true
  })
}

/**
 * Grow the box to the message instead of making the message fit the box.
 *
 * Two fixed rows meant that anything longer than a sentence was written through
 * a two-line window, with the beginning of the request scrolled out of sight
 * while its end was being typed — and the assistant rewards long, specific
 * requests, so the box was worst exactly when it was being used best.
 *
 * It grows to eight rows, or to a third of the visible height, whichever comes
 * first. The second limit is the one that matters on a phone: with the keyboard
 * up there may only be 300px of modal left, and a composer entitled to 192px of
 * it would leave the conversation it belongs to with almost nothing.
 */
const MAX_COMPOSER_ROWS = 8
const MAX_COMPOSER_VIEWPORT_SHARE = 0.3

function autoGrow() {
  const field = promptField.value
  const box = fieldEl.value
  if (!field || !box) return

  // The textarea always stands at its full content height and never scrolls
  // itself; the box around it is what clips and scrolls. Both children are laid
  // out inside that one scroller, so a scrollbar takes the same width from each
  // and they can never wrap at different columns.
  field.style.height = 'auto'
  field.style.height = `${field.scrollHeight}px`

  const lineHeight = parseFloat(getComputedStyle(field).lineHeight) || 24
  const padding = field.offsetHeight - field.clientHeight
  const viewport = typeof window === 'undefined' ? Infinity : window.innerHeight

  box.style.maxHeight = `${Math.min(
    lineHeight * MAX_COMPOSER_ROWS + padding,
    Math.max(lineHeight * 2 + padding, viewport * MAX_COMPOSER_VIEWPORT_SHARE),
  )}px`

  keepCaretVisible()
}

/**
 * Keep the line being typed off the bottom edge.
 *
 * The browser scrolls a focused field's caret into view on its own, but it
 * stops at the caret's own box — which leaves the composer's bottom padding
 * outside the view and clips the last line by a few pixels. Writing at the end
 * of the draft is what people do almost all of the time here, so that is the
 * case worth handling: when the caret is at the end, so is the scroller.
 */
function keepCaretVisible() {
  const field = promptField.value
  const box = fieldEl.value
  if (!field || !box) return
  if ((field.selectionStart ?? 0) < prompt.value.length) return

  box.scrollTop = box.scrollHeight
}

function onPromptInput() {
  syncMentionRange()
  autoGrow()
}

// The draft is also written to by the idea chips, the follow-ups and the
// document instruction, none of which pass through `input`.
watch(prompt, () => nextTick(autoGrow))

function focusPrompt() {
  nextTick(() => promptField.value?.focus())
}

function applyIdea(idea) {
  prompt.value = idea.prompt
  logEvent('ai_chat_idea_used', { idea: idea.key })
  focusPrompt()
}

/**
 * Put a suggested next request in the message box, ready to send or edit.
 *
 * Deliberately not sent on click, for the same reason the document instruction
 * below is not: every message costs the author part of a monthly allowance, and
 * a one-click send would make the cheapest-looking control on screen the only
 * one that spends money. Filling the box keeps the charge attached to the send
 * button, where the author already expects it — and leaves the suggestion
 * editable, which is often what makes it right.
 */
function applyFollowUp(followUp) {
  if (isRunning.value) return

  prompt.value = followUp.prompt
  logEvent('ai_chat_follow_up_used')
  focusPrompt()
}

/**
 * Take files onto the message, and say once why any were refused.
 *
 * One group-level refusal rather than one per file: dragging six onto a
 * three-file tier should say "three at a time" once, not stack the same
 * sentence three times over the box it belongs to.
 */
function addFiles(files) {
  if (!files?.length) return
  if (!guardAiRequest()) return

  attachmentRefusal.value = attachments.add(files)
  logEvent('ai_chat_document_attached', { count: files.length })
  focusPrompt()
}

function pickFiles(event) {
  addFiles(event.target.files)
  // Cleared so picking the same file again after removing it still fires a
  // change event.
  event.target.value = ''
}

function removeAttachment(localId) {
  attachments.remove(localId)
  attachmentRefusal.value = null
  focusPrompt()
}

/**
 * Take every file off the message, whatever state it is in.
 *
 * Uploads in flight are aborted rather than left running: one landing after
 * the composer has been cleared and retyped would put a file on a message that
 * is no longer about it, and the author would have no way to see that it had.
 */
function clearAttachment() {
  attachments.clear()
  attachmentRefusal.value = null
}

/**
 * The gesture people reach for before they look for a button.
 *
 * A scan being turned into a form is almost always already on screen — in a
 * mail client, a downloads shelf, a folder beside the browser — and dragging it
 * onto the conversation is both faster than finding the paperclip and the thing
 * an owner tries first. Only files are taken; dragging a block around the
 * editor behind the modal must not raise a drop target.
 */
function hasFiles(event) {
  return Array.from(event?.dataTransfer?.types || []).includes('Files')
}

function onDragEnter(event) {
  if (!hasFiles(event) || isRunning.value) return
  dragDepth += 1
  isDropTarget.value = true
}

function onDragOver(event) {
  if (!hasFiles(event) || isRunning.value) return
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  isDropTarget.value = true
}

function onDragLeave() {
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) isDropTarget.value = false
}

function onDrop(event) {
  dragDepth = 0
  isDropTarget.value = false
  if (isRunning.value) return

  const files = event?.dataTransfer?.files
  if (!files?.length) return

  logEvent('ai_chat_document_dropped', { count: files.length })
  addFiles(files)
}

/**
 * A screenshot pasted straight into the box.
 *
 * Cropping a form on screen and pressing paste is how a lot of these arrive,
 * and there is no file on disk to attach. Only intercepted when the clipboard
 * actually holds a document — pasting text is by far the more common thing to
 * do here and must go on working exactly as it does.
 */
function onPromptPaste(event) {
  if (isRunning.value) return

  const files = Array.from(event.clipboardData?.files || [])
  if (!files.length) return

  event.preventDefault()
  logEvent('ai_chat_document_pasted', { count: files.length })
  addFiles(files)
}

/**
 * Keys the picker owns while it is open, and which the message box must not act
 * on — Enter in particular, which otherwise sends the message instead of
 * accepting the highlighted block.
 */
const MENTION_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'])
const CARET_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'])

function closeMentions() {
  mentionRange.value = null
  mentionIndex.value = 0
}

/** Where the caret is, and therefore whether a tag is being typed. */
function syncMentionRange() {
  const field = promptField.value
  const caret = field ? (field.selectionStart ?? prompt.value.length) : prompt.value.length
  mentionRange.value = activeMentionQuery(prompt.value, caret, formFields.value)
  mentionIndex.value = 0
}

function putCaretAt(position) {
  nextTick(() => {
    const field = promptField.value
    if (!field) return
    field.focus()
    field.setSelectionRange(position, position)
  })
}

function chooseMention(block) {
  if (!block || !mentionRange.value) return
  const { value, caret } = insertMention(prompt.value, mentionRange.value, block)
  prompt.value = value
  closeMentions()
  putCaretAt(caret)
}

/**
 * Backspace at the end of a tag takes the whole tag.
 *
 * A tag is drawn as one object, so it has to delete as one: pressing backspace
 * and watching "@טלפון" become "@טלפו" — still pill-shaped, no longer resolving,
 * no longer pointing at anything — is the interface contradicting itself at the
 * exact moment the author is trying to undo something. This is what every
 * mention input does, and it is why the panel no longer needs a separate row of
 * chips underneath explaining which words were tags and offering an × for each.
 *
 * Only with a collapsed caret: a selection that happens to end on a tag is a
 * selection, and the author has already said what to delete.
 */
function deleteMentionBefore(event) {
  const field = promptField.value
  if (!field) return false
  if (field.selectionStart !== field.selectionEnd) return false

  const caret = field.selectionStart ?? 0
  const tag = mentions.value.find(mention => mention.end === caret)
  if (!tag) return false

  event.preventDefault()
  // Takes the space the tag was inserted with, so deleting a tag mid-sentence
  // does not leave a double space behind for the author to tidy by hand.
  const { value, caret: next } = removeMention(prompt.value, tag)
  prompt.value = value
  closeMentions()
  putCaretAt(next)
  logEvent('ai_chat_tag_removed')

  return true
}

/**
 * The visible way in.
 *
 * Typing "@" is faster and nobody discovers it, least of all on a phone where
 * the character is behind a keyboard switch. Pressing the button writes the
 * trigger where the caret already is and opens the list, so both routes end up
 * in exactly the same state.
 */
function toggleMentionPicker() {
  if (mentionOpen.value) {
    closeMentions()
    promptField.value?.focus()
    return
  }

  const field = promptField.value
  const caret = field ? (field.selectionStart ?? prompt.value.length) : prompt.value.length
  const before = prompt.value.slice(0, caret)
  // Mid-word the trigger would read as part of that word — an email address,
  // most likely — and would not open anything.
  const spacer = before.length && !/\s$/.test(before) ? ' ' : ''
  const position = before.length + spacer.length + MENTION_TRIGGER.length

  prompt.value = `${before}${spacer}${MENTION_TRIGGER}${prompt.value.slice(caret)}`
  putCaretAt(position)
  nextTick(syncMentionRange)
}

function moveMentionHighlight(step) {
  const count = mentionCandidates.value.length
  if (!count) return
  mentionIndex.value = (mentionIndex.value + step + count) % count
}

function onPromptKeydown(event) {
  // Mid-composition Enter confirms a character in the input method; treating it
  // as "send" cuts the word in half and posts the fragment.
  if (event.isComposing || event.keyCode === 229) return

  if (mentionOpen.value && MENTION_KEYS.has(event.key)) {
    if (event.key === 'ArrowDown') return void (event.preventDefault(), moveMentionHighlight(1))
    if (event.key === 'ArrowUp') return void (event.preventDefault(), moveMentionHighlight(-1))
    if (event.key === 'Escape') {
      // The modal closes on Escape too, and dismissing the whole conversation
      // because someone changed their mind about a tag would lose the draft.
      event.preventDefault()
      event.stopPropagation()
      closeMentions()
      return
    }
    if (event.key === 'Tab' || !event.shiftKey) {
      event.preventDefault()
      chooseMention(mentionCandidates.value[mentionIndex.value])
      return
    }
  }

  if (event.key === 'Backspace' && deleteMentionBefore(event)) return

  if (event.key !== 'Enter' || event.shiftKey) return
  event.preventDefault()
  send()
}

// Arrow keys and clicks move the caret without changing the text, and a caret
// that has left the trigger is no longer typing a tag.
function onPromptKeyup(event) {
  if (mentionOpen.value && MENTION_KEYS.has(event.key)) return
  if (CARET_KEYS.has(event.key)) syncMentionRange()
}

function changeIcon(type) {
  return {
    added: 'i-heroicons-plus-circle',
    updated: 'i-heroicons-pencil-square',
    removed: 'i-heroicons-minus-circle',
    moved: 'i-heroicons-arrows-up-down',
    logic: 'i-heroicons-arrows-right-left',
    refused: 'i-heroicons-lock-closed',
    renamed: 'i-heroicons-tag',
    settings: 'i-heroicons-adjustments-horizontal',
    notifications: 'i-heroicons-envelope',
    rename_too_long: 'i-heroicons-exclamation-triangle',
  }[type] || 'i-heroicons-check-circle'
}

/**
 * The owner's name for a settings group.
 *
 * The server sends the action it carried out — `set_branding` — because that is
 * what it is sure of. Rendering that string in a Hebrew editor would be a
 * regression on its own, so the identifier is translated here rather than being
 * written in Hebrew on the wire, where a model could invent a variation of it.
 */
function settingGroupLabel(action) {
  const key = `editor.ai_chat.setting_groups.${action}`
  const label = te(key) ? t(key) : null
  return label || t('editor.ai_chat.setting_groups.fallback')
}

/**
 * The owner's name for one of the emails the form sends.
 *
 * Same reasoning as the settings groups above: the server sends the action it
 * carried out, and the Hebrew for it belongs in the locale file rather than on
 * the wire where a model could paraphrase it.
 */
function notificationGroupLabel(action) {
  const key = `editor.ai_chat.notification_groups.${action}`
  return te(key) ? t(key) : t('editor.ai_chat.notification_groups.fallback')
}

function changeLabel(change) {
  if (change?.type === 'settings') {
    return t('editor.ai_chat.changes.settings', { name: settingGroupLabel(change?.name) })
  }

  if (change?.type === 'notifications') {
    return t('editor.ai_chat.changes.notifications', { name: notificationGroupLabel(change?.name) })
  }

  const name = change?.name || t('editor.ai_chat.untitled_block')
  return t(`editor.ai_chat.changes.${change?.type || 'updated'}`, { name })
}

/**
 * The kind of block a change entry is about, in the owner's language.
 *
 * Two entries that name the same block read identically, and an owner who
 * asked for a table twice and got a matrix once and a text block once had no
 * way to tell the second turn from the first — it looked like the request had
 * been ignored or the reply repeated. The kind is the difference, and it is
 * also the fastest way to see the assistant reach for the wrong block.
 *
 * The server sends `field_type` with every entry; the live form is consulted
 * as a fallback for turns stored before it did. A block that has since been
 * deleted resolves to nothing and the entry simply reads as it always did.
 */
function changeTypeLabel(change) {
  const type = change?.field_type
    || (change?.id ? (form.value?.properties || []).find(field => field?.id === change.id)?.type : null)

  return type ? (blocksTypes[type]?.title || '') : ''
}

/**
 * The colour of a change entry's icon.
 *
 * The list is read at a glance, and at a glance it is a column of identical
 * grey marks. Additions are the thing an owner is usually looking for and
 * removals the thing they need to catch, so those two carry colour and the
 * rest — edits, moves, logic — stay quiet. Refusals are amber for the same
 * reason `isWarningChange` exists: a lock icon in success grey is read as a
 * success.
 */
function changeTone(change) {
  if (isWarningChange(change) || change?.type === 'refused') return 'text-amber-600'
  if (change?.type === 'notifications') return 'text-brand-500'
  if (change?.type === 'added') return 'text-emerald-600'
  if (change?.type === 'removed') return 'text-ink-500'
  return 'text-ink-400'
}

const OUTCOME_ICONS = {
  changed: 'i-heroicons-check-circle',
  partial: 'i-heroicons-exclamation-circle',
  partial_pending: 'i-heroicons-clock',
  pending_confirmation: 'i-heroicons-clock',
  signing_saved: 'i-heroicons-check-circle',
  request_done: 'i-heroicons-check-circle',
  blocked: 'i-heroicons-no-symbol',
  no_change: 'i-heroicons-minus-circle',
  answer: 'i-heroicons-chat-bubble-left-right',
  plan: 'i-heroicons-list-bullet',
  stale: 'i-heroicons-exclamation-triangle',
  rolled_back: 'i-material-symbols-undo',
  link_ready: 'i-heroicons-link',
  link_partial: 'i-heroicons-exclamation-circle',
  rows_ready: 'i-heroicons-queue-list',
  rows_partial: 'i-heroicons-exclamation-circle',
}

const OUTCOME_TONES = {
  changed: 'text-emerald-600',
  partial: 'text-amber-600',
  partial_pending: 'text-amber-600',
  pending_confirmation: 'text-amber-600',
  signing_saved: 'text-emerald-600',
  request_done: 'text-emerald-600',
  blocked: 'text-amber-600',
  stale: 'text-amber-600',
  link_ready: 'text-emerald-600',
  link_partial: 'text-amber-600',
  rows_ready: 'text-emerald-600',
  rows_partial: 'text-amber-600',
}

/**
 * Which of the outcome statuses a turn ended in.
 */
function outcomeIcon(message) {
  return OUTCOME_ICONS[executionStatusKey(message)] || 'i-heroicons-information-circle'
}

function outcomeTone(message) {
  return OUTCOME_TONES[executionStatusKey(message)] || 'text-ink-400'
}

/**
 * The model's sentence for this turn, when there is one.
 *
 * There is not one on any turn that touched the form. `FormChatResult::summary`
 * returns the model's answer only for `answer` and `plan`; for every other
 * status it returns `trans('messages.ai_form_chat.outcome_' . $status)` — a
 * fixed string, the same characters on every such turn forever.
 *
 * Printed above a status line rendered from that same status, it read as the
 * model describing this particular edit. It was not. Two consecutive edits
 * therefore rendered identically, and a customer reported the second request
 * as never having run: both blocks were in the form, and nothing on screen
 * distinguished the receipts. The change list does distinguish them, so this
 * yields the space to it.
 */
function proseFor(message) {
  // A stale turn's content is written here, not by the server: the result was
  // computed against a form that has since changed, and the sentence explains
  // that rather than reporting an edit.
  if (message.applicationStatus === 'stale') return message.content

  const status = message.execution?.status
  if (status && !['answer', 'plan'].includes(status)) return ''

  return message.content
}

function outcomeRows(message) {
  return (message.outcomes || []).filter(outcome => outcome.status !== 'applied' || message.applicationStatus === 'stale')
}

/**
 * Everything the turn could not do, as one list.
 *
 * These were three lists in the same amber, stacked: the rejected operations
 * with their reason codes, the model's own prose about those rejections, and
 * the validation verdict. A single plan limit could occupy all three — "not
 * done: signature field", then "this capability is not available on your
 * plan", then a sentence from the model saying the same — which made the
 * loudest colour in the panel also the most repetitive thing in it.
 *
 * Sentences that arrive identical are collapsed. Near-duplicates are not, and
 * cannot be: the model writes its own prose and the reason codes are
 * translated. What this guarantees is one heading, one colour, and one place
 * to look, which is most of what the stacking cost.
 */
function problemsFor(message) {
  const rows = []
  const seen = new Set()

  const push = (text, testid) => {
    const value = String(text ?? '').trim()
    if (!value || seen.has(value)) return
    seen.add(value)
    rows.push({ key: `${rows.length}-${testid || ''}`, text: value, testid })
  }

  outcomeRows(message).forEach((outcome, index) => {
    // A refused personal link names its recipient, the field it stopped at
    // and what would fix it, which a reason code alone cannot.
    const prefillProblem = chatPrefillProblem(outcome, t)
    if (prefillProblem) {
      push(prefillProblem, `ai-chat-operation-${message.id}-${index}`)
      return
    }
    // So does a refused signing round: whose address, which question, what
    // the plan allows.
    const signingProblem = chatSigningProblem(outcome, t)
    if (signingProblem) {
      push(signingProblem, `ai-chat-operation-${message.id}-${index}`)
      return
    }
    const requestProblem = chatRequestProblem(outcome, t)
    if (requestProblem) {
      push(requestProblem, `ai-chat-operation-${message.id}-${index}`)
      return
    }

    const name = outcome.name || t('editor.ai_chat.outcomes.form_action')
    const action = t(`editor.ai_chat.outcomes.operation_${outcome.status}`)
    const reason = outcome.status === 'applied'
      ? ''
      : t(`editor.ai_chat.outcomes.reasons.${chatOutcomeReasonKey(outcome)}`)

    push(reason ? `${action}: ${name} — ${reason}` : `${action}: ${name}`, `ai-chat-operation-${message.id}-${index}`)
  })

  for (const limitation of message.limitations || []) push(limitation)

  if (['preexisting_errors', 'rejected'].includes(message.execution?.validation)) {
    push(
      t(`editor.ai_chat.outcomes.validation_${message.execution.validation}`),
      `ai-chat-validation-${message.id}`,
    )
  }

  return rows
}

/**
 * Which outcome a turn ended in.
 *
 * Split out from the label because the icon beside the sentence has to agree
 * with it, and the two are not the same thing: a turn whose confirmation was
 * declined reports `pending_confirmation` from the server and reads as
 * "partial" here.
 */
function executionStatusKey(message) {
  if (message.rolledBack) return 'rolled_back'
  if (message.applicationStatus === 'stale') return 'stale'
  const round = message.signingRound?.status
  const requests = (message.requests || []).map(request => request.status)
  if (message.confirmation?.status === 'pending' || round === 'pending' || round === 'saving'
    || requests.some(status => status === 'pending' || status === 'saving')) {
    return message.applicationStatus === 'applied' ? 'partial_pending' : 'pending_confirmation'
  }
  // A round saved on confirmation is the change this turn made, whether or
  // not it also edited the form.
  if (round === 'applied' && message.applicationStatus !== 'applied') return 'signing_saved'
  if (requests.includes('applied') && message.applicationStatus !== 'applied') return 'request_done'
  if (message.applicationStatus === 'applied') {
    const partial = message.execution?.status === 'partial'
      || ['declined', 'expired'].includes(message.confirmation?.status)
    return partial ? 'partial' : 'changed'
  }
  const status = message.execution?.status
  // A turn that only prepared links left the form as it was; saying "no
  // change" over a link the owner asked for would read as a failure.
  if (message.prefillLinks?.length) return status === 'link_ready' ? 'link_ready' : 'link_partial'
  // Rows for the batch fill list are the same kind of hand-over: the form is
  // untouched, and the rows wait on the card.
  if (message.batchFill?.rows?.length) return status === 'rows_ready' ? 'rows_ready' : 'rows_partial'
  return ['blocked', 'answer', 'plan'].includes(status) ? status : 'no_change'
}

function executionStatusLabel(message) {
  const key = executionStatusKey(message)
  if (key === 'link_ready' || key === 'link_partial') {
    const count = message.prefillLinks.length
    return t(`editor.ai_chat.outcomes.${key}`, { count }, count)
  }
  if (key === 'rows_ready' || key === 'rows_partial') {
    const count = message.batchFill.rows.length
    return t(`editor.ai_chat.outcomes.${key}`, { count }, count)
  }
  return t(key === 'rolled_back' ? 'editor.ai_chat.rolled_back' : `editor.ai_chat.outcomes.${key}`)
}

/**
 * The caveats under a turn's links, as sentences.
 *
 * A lock is a change to the form, so undoing the turn takes its caveats with
 * it; whatever is true of the link itself stays. Those that can cost the
 * owner a client — a draft that will not open, a locked field nobody can fill
 * — are marked as warnings rather than read as small print.
 */
const PREFILL_WARNING_NOTICES = new Set([
  'form_not_published', 'form_closed', 'sensitive_values', 'lock_after_save_required', 'lock_for_everyone_required',
])

/**
 * Remember on the turn that its rows were added, so the card — and the
 * transcript after a reload — says so instead of offering the buttons again.
 */
function markBatchFillSaved(message, status) {
  if (!message.batchFill) return
  message.batchFill = { ...message.batchFill, status }
  logEvent('ai_chat_batch_fill_saved', { rows: message.batchFill.rows.length, mode: status })
}

function prefillNoticesFor(message) {
  return (message.prefillNotices || [])
    .filter(notice => !(message.rolledBack && PREFILL_LOCK_NOTICE_CODES.has(notice.code)))
    .map(notice => ({
      code: notice.code,
      warning: PREFILL_WARNING_NOTICES.has(notice.code),
      text: t(`editor.ai_chat.prefill_links.notices.${notice.code}`, { fields: (notice.fields || []).join(', ') }),
    }))
}

function persistenceLabel(message) {
  if (message.restored) return t('editor.ai_chat.outcomes.save_unverified')
  if (workingFormStore.saveError) return t('editor.ai_chat.outcomes.save_failed')
  if (workingFormStore.isSaving) return t('editor.ai_chat.outcomes.save_pending')
  return t('editor.ai_chat.outcomes.save_separate')
}

/**
 * Whether a change entry describes something the assistant could not do.
 *
 * These sit in a list that is otherwise a run of successes, and read as one
 * more of them when they share the successes' colour. The single line saying
 * a rename did not happen is the one line in the receipt the owner has to
 * see, so it does not get to look like the rest.
 */
function isWarningChange(change) {
  return change?.type === 'rename_too_long'
}

/**
 * Whether a change entry can still take the author to the block it describes.
 *
 * A removed block has nothing to open, and a rolled-back turn's entries
 * describe a form state that no longer exists — following either would select
 * the wrong field or none at all.
 */
function isReviewable(change, message) {
  return Boolean(
    change?.id
    && change.type !== 'removed'
    && !message.rolledBack
    && formFieldIds.value.has(change.id),
  )
}

/**
 * Open the block a change describes, in the editor behind this modal.
 *
 * The modal closes, because the assistant covers the very form it just edited
 * and reviewing a change with it in the way is not reviewing anything. The
 * transcript survives — the component stays mounted for the editor's lifetime —
 * so reopening resumes the conversation where it left off.
 */
function reviewChange(change) {
  if (isRunning.value) return

  isOpen.value = false
  workingFormStore.openSettingsForField({ id: change.id })
  logEvent('ai_chat_change_reviewed', { change: change.type })
}

/**
 * Rolling back an older turn necessarily discards the ones built on top of it,
 * so the button says how many rather than surprising the author afterwards.
 */
function rollbackLabel(message) {
  const later = laterAppliedTurns(message)

  return later === 0
    ? t('editor.ai_chat.rollback')
    : t('editor.ai_chat.rollback_with_later', { count: later }, later)
}

function laterAppliedTurns(message) {
  const index = messages.value.indexOf(message)

  return messages.value
    .slice(index + 1)
    .filter(entry => entry.snapshot && !entry.rolledBack)
    .length
}

function requestUpgrade() {
  if (!canUseAi.value) {
    useAppModals().openUserSettings('billing')
    return
  }
  // An organisation's pool is extended by a pack from Formy, not a plan.
  if (isContractQuota.value) {
    openPlanLimitUpgrade(contractQuotaRefusal(quota.value))
    return
  }
  logEvent('ai_chat_upgrade_requested')
  openPlanLimitUpgrade({
    type: 'plan_limit',
    code: 'ai_generations',
    target_plan: aiUpgradePlan.value,
  })
}

/**
 * How far the form is over its field cap right now, as an upgrade prompt takes
 * it, or null when it fits.
 *
 * Live rather than the count the turn reported: the owner may already have
 * removed questions, or upgraded, and a notice still saying "12 over" after
 * either reads as the editor not noticing.
 */
const fieldOverage = computed(() => (billingEnabled
  ? fieldLimitOverage(form.value?.properties, form.value, currentWorkspace.value, planMatrix)
  : null))
// A draft saves at any length and is only kept from going public, so the
// notice says what the cap costs it: publishing, not the save.
const isDraft = computed(() => form.value?.visibility === 'draft')

/** The newest import that is still in the form and put it over the cap. */
const overLimitImport = computed(() => [...messages.value].reverse().find(message => (
  message.documentImport?.over_limit && message.applicationStatus === 'applied' && !message.rolledBack
)) ?? null)

function showsImportOverage(message) {
  return Boolean(fieldOverage.value) && message === overLimitImport.value
}

function importReceipt(documentImport) {
  const count = documentImport.imported
  const receipt = t('editor.ai_chat.import.receipt', { count }, count)
  const total = documentImport.pages_total

  if (!total || total < 2) return receipt

  return `${receipt} ${t('editor.ai_chat.import.pages', { read: documentImport.pages_read ?? 0, total })}`
}

function upgradeForImport() {
  const overage = fieldOverage.value
  if (!overage) return
  logEvent('ai_chat_import_upgrade_requested', { fields: overage.current, limit: overage.limit })
  openPlanLimitUpgrade(overage)
}

function guardAiRequest() {
  if (canUseAi.value && !isExhausted.value) return true
  requestUpgrade()
  return false
}

/**
 * What to tell the author when a turn does not land.
 *
 * Server messages are preferred, because the ones this product writes are
 * Hebrew and specific — but only the ones it writes. A 500 is answered by the
 * framework with `{"message": "Server Error"}`, and an unhandled exception can
 * put its own English text in the same field, so passing the field through
 * unconditionally shows framework internals to an audience that does not read
 * English and cannot act on them either way. The throttle is the case that was
 * noticed first ("Too Many Attempts."); it was not the only one.
 *
 * So a server message is used when it looks like product copy — it contains
 * Hebrew — and a fault is described in our own words otherwise. In an English
 * workspace that still trades "Server Error" for a sentence that says what to
 * do next, which is the better of the two.
 *
 * Which of our own words matters as much as choosing them. `generic_error` ends
 * with "try describing it differently": sound advice for a request the model
 * could not act on, and actively misleading for anything else. When a missing
 * key in the response schema failed every chat turn, that line told each author
 * their wording was the problem and sent them rewriting a request that could
 * never have succeeded. A completion the server marked `failed` threw inside
 * our job — provider outage, bad schema, timeout — and is never the author's
 * phrasing. A failed status read, on the other hand, does not establish that
 * the job failed. Neither error alone is evidence of a refund.
 */
function errorMessageFor(turnError) {
  const status = turnError?.response?.status || turnError?.statusCode

  if (turnError?.message === 'chat_poll_error') return t('editor.ai_chat.poll_error')
  if (turnError?.message === 'chat_timeout') return t('editor.ai_chat.timeout_error')
  if (status === 429) return t('editor.ai_chat.rate_limited')

  // A message we wrote ourselves wins over both generic lines: "the form was
  // deleted while you were working on it" is worth more than either.
  const written = readableServerMessage(turnError, { locale: locale.value })
  if (written) return written

  if (turnError?.message === 'chat_invalid_result') return t('editor.ai_chat.invalid_result')
  if (turnError?.message === 'chat_failed' || status >= 500) return t('editor.ai_chat.service_error')

  return t('editor.ai_chat.generic_error')
}

function send() {
  if (!hasPrompt.value || isRunning.value) return
  if (!guardAiRequest()) return

  const message = prompt.value.trim()
  const requestFormId = formId.value
  const requestSessionId = workingFormStore.historySessionId
  const requestState = captureChatFormState(form.value)
  // A stopped turn's request may still be in flight — `cancel()` cannot settle
  // a chain that has not started polling yet — so its handlers can run after
  // the author has already sent another message. Every handler below is gated
  // on this still being the newest turn, or a stale one would write into the
  // transcript and, worse, release the editor lock while a real turn runs.
  const turn = ++activeTurn
  // Read the tags off the message before the box is cleared: the wire format is
  // unchanged, so a tagged sentence reaches the assistant exactly as a ticked
  // checklist used to.
  const focusFieldIds = mentionedBlockIds(message, formFields.value)
  // Read before the composer is cleared, and named on the message so the
  // transcript keeps what the turn was actually given rather than only the
  // sentence written beside it.
  const attachmentIds = attachments.ids.value
  const attachmentNames = attachments.ready.value.map(item => item.name)
  // Kept so a refusal can hand them back. The tray empties on send because the
  // message bubble takes the files over, but a turn the server never accepted
  // leaves the author staring at a restored sentence with the scans it was
  // about gone, and no way to attach them again without finding the originals.
  const attachmentRows = attachments.ready.value.map(item => ({
    id: item.id, name: item.name, size: item.size, mimeType: item.mimeType,
  }))

  expirePendingConfirmations()
  const priorHistory = history.value
  turnHasFiles.value = attachmentIds.length > 0
  pushMessage({ role: 'user', content: message, attachments: attachmentNames })
  prompt.value = ''
  // The files went with the message. An upload still in flight had nothing to
  // go with, so it is aborted rather than left to land in a composer that has
  // since been cleared and retyped.
  clearAttachment()
  closeMentions()
  workingFormStore.setAiChatBusy(true)
  logEvent('ai_chat_turn_started', {
    prompt_length: message.length,
    attachments: attachmentIds.length,
    // Named for the checklist it replaced, and deliberately left that way: the
    // question the metric answers — how often authors point at a block — is
    // only worth asking across the change in how they do it.
    selected_fields: focusFieldIds.length,
  })

  chat.send({
    prompt: message,
    formStructure: {
      title: requestState.title,
      properties: requestState.properties,
      // What the form already looks like and how it already behaves, so a
      // request for something it already has is answered rather than
      // "changed".
      settings: requestState.form_settings,
    },
    focusFieldIds,
    history: priorHistory,
    formId: requestFormId,
    workspaceId: form.value?.workspace_id || currentWorkspace.value?.id || null,
    presentationStyle: requestState.presentation_style,
    attachmentIds,
  })
    .then((result) => {
      if (turn !== activeTurn || requestSessionId !== workingFormStore.historySessionId || !result) return
      if (!requestFormId && result.completionId && requestSessionId === workingFormStore.historySessionId) {
        workingFormStore.trackAiCompletion(result.completionId)
      }

      // A result that only hands over links has nothing to apply, so the form
      // having moved on underneath it overwrites nothing.
      // A signing round is not applied to the editor: it is saved, on
      // confirmation, against the round the form has saved — so the editor
      // having moved on underneath it overwrites nothing either.
      const appliesSomething = Boolean(result.properties || result.settings || result.form_title || editorProposals(result.proposals).length)
      const handsOver = Boolean(result.prefillLinks?.length || result.batchFill)
      if (!sameChatFormState(form.value, requestState) && (appliesSomething || !handsOver)) {
        // The edits wait for a fresh request; a link does not. It was built
        // from the saved form, the turn was charged for it, and resending would
        // be charged again. What it cannot carry is the lock, which was one of
        // the edits not applied.
        const prefillLinks = (result.prefillLinks || []).map(link => ({
          ...link,
          fields: link.fields.map(field => ({ ...field, locked: false })),
        }))
        pushMessage({
          role: 'assistant',
          content: t('editor.ai_chat.stale_result'),
          answer: normalizeChatAnswer(result.answer),
          completionId: result.completionId,
          outcomes: result.outcomes,
          execution: result.execution,
          limitations: result.limitations,
          applicationStatus: 'stale',
          changes: [],
          snapshot: null,
          prefillLinks,
          prefillNotices: (result.prefillNotices || []).filter(notice => !PREFILL_LOCK_NOTICE_CODES.has(notice.code)),
          // Rows are read against the saved form too, and wait on the owner.
          batchFill: result.batchFill || null,
          // Like a link, a round is checked against the saved form when it is
          // confirmed, not against the editor, so it still stands.
          signingRound: canApplyChatResult(result) && signingRoundFrom(result.proposals)
            ? { ...signingRoundFrom(result.proposals), status: 'pending', error: null }
            : null,
          requests: canApplyChatResult(result) ? requestsFrom(result.proposals) : [],
          openPage: result.openPage,
        })
        prompt.value = message
        logEvent('ai_chat_result_stale')
        return
      }

      const canApply = canApplyChatResult(result)
      const properties = canApply && result.execution?.validation !== 'rejected' ? result.properties : null
      const proposals = canApply ? editorProposals(result.proposals) : []
      const signingRound = canApply ? signingRoundFrom(result.proposals) : null
      const requests = canApply ? requestsFrom(result.proposals) : []
      // Each waits for the owner in a card of its own.
      const asksOwner = signingRound !== null || requests.length > 0
      // A form copied whole from the owner's file lands even above the plan's
      // field cap. The notice under the reply says so with the numbers, and
      // saving is where the cap holds.
      const allowFieldOverage = (result.documentImport?.imported ?? 0) > 0

      // Consequential work stops here rather than landing. `buildConfirmation`
      // returns null for the ordinary turn, which is the path below.
      const confirmation = buildConfirmation({
        form: form.value,
        properties,
        changes: result.changes,
        proposals,
        hasSubmissions: hasSubmissions.value,
      })

      // A style switch that prunes nothing needs no permission — the manual
      // switch in the editor settings applies it outright too, and asking for
      // a confirmation that cannot be refused meaningfully is how owners learn
      // to click through the ones that matter.
      const immediateStyle = confirmation ? null : styleFrom(proposals)

      // Held back only when the edit itself is what destroys something; a
      // style-only confirmation lets its harmless block edits land now.
      const applyNow = confirmation?.properties ? null : properties

      const rename = canApply && typeof result.form_title === 'string' && result.form_title !== ''
        ? result.form_title
        : null

      // Settings ride the same undo step as the blocks. They are held back
      // alongside them when a confirmation is pending, so approving or
      // refusing decides the whole turn rather than half of it.
      const settingsNow = canApply && !confirmation?.properties ? result.settings : null

      const snapshot = (applyNow || immediateStyle || rename || settingsNow)
        ? applyTurn({ properties: applyNow, style: immediateStyle, title: rename, settings: settingsNow, allowFieldOverage })
        : null

      if (snapshot === false) {
        prompt.value = message
        messages.value.pop()
        return
      }

      if (confirmation) {
        // Whatever this turn held back travels with the confirmation, so
        // approving carries out the whole turn and refusing discards it whole.
        if (!settingsNow && result.settings) confirmation.settings = result.settings
        confirmation.allowFieldOverage = allowFieldOverage
        confirmation.expectedState = captureChatFormState(form.value)
        confirmation.sessionId = requestSessionId
      }

      pushMessage({
        role: 'assistant',
        content: result.summary || t(snapshot ? 'editor.ai_chat.applied_fallback' : 'editor.ai_chat.outcomes.no_change'),
        answer: normalizeChatAnswer(result.answer),
        completionId: result.completionId,
        execution: result.execution,
        outcomes: result.outcomes,
        limitations: result.limitations,
        applicationStatus: snapshot ? 'applied' : (confirmation || asksOwner ? 'pending_confirmation' : 'not_applied'),
        changes: visibleChatChanges(result, { snapshot, confirmation, canApply }),
        snapshot,
        afterState: snapshot ? captureChatFormState(form.value) : null,
        rolledBack: false,
        confirmation,
        signingRound: signingRound ? { ...signingRound, status: 'pending', error: null } : null,
        requests,
        openPage: result.openPage,
        // Suppressed while a confirmation is open: the turn is asking for a
        // decision, and offering a different next step alongside it is how a
        // confirmation gets clicked through without being read.
        followUps: confirmation || asksOwner ? [] : result.followUps,
        documentImport: result.documentImport,
        // Built from the saved form, so they stand whether or not this turn's
        // edits land: a link does not depend on the editor.
        prefillLinks: result.prefillLinks || [],
        prefillNotices: result.prefillNotices || [],
        batchFill: result.batchFill || null,
      })

      // Integrations live in their own query cache, which nothing about this
      // turn would otherwise touch. Without this the notifications sidebar goes
      // on showing the previous wording — or no notification at all — until it
      // happens to refetch, and the owner who opens it to check reads it as the
      // assistant having done nothing.
      if (result.notifications?.length && form.value?.id) {
        invalidateIntegrations(form.value.id)
        invalidateEmailFieldStatuses(form.value.id)
      }

      logEvent(snapshot ? 'ai_chat_turn_applied' : 'ai_chat_turn_finished', {
        changes: result.changes.length,
        notifications: result.notifications?.length ?? 0,
        execution_status: result.execution?.status ?? null,
        confirmation_required: Boolean(confirmation || asksOwner),
        signing_round: Boolean(signingRound),
        requests: requests.map(request => request.action).join(','),
        follow_ups: result.followUps?.length ?? 0,
        imported_questions: result.documentImport?.imported ?? 0,
        import_over_limit: result.documentImport?.over_limit === true,
        prefill_links: result.prefillLinks?.length ?? 0,
        batch_fill_rows: result.batchFill?.rows?.length ?? 0,
      })
    })
    .catch((turnError) => {
      if (turn !== activeTurn || requestSessionId !== workingFormStore.historySessionId) return

      // Never reached the server, was turned away by it, or failed and had
      // the server hand the files back: either way the staged files are
      // there, so give them back rather than making the author dig the
      // originals out again to send the same message.
      if (!chat.wasAccepted.value || turnError?.data?.attachmentsKept) attachments.restore(attachmentRows)

      if (turnError?.message === 'chat_cancelled') {
        // Flagged apart from a failure on purpose. Both leave the form
        // untouched, but someone who pressed stop made a decision — they are
        // not stuck, and `detectRepeatIntent` must not read it as evidence that
        // they need rescuing.
        pushMessage({ role: 'assistant', content: t('editor.ai_chat.stopped'), failed: true, cancelled: true })
        return
      }
      if (handlePlanLimitError(turnError)) {
        // The upgrade dialog is the message. Restoring the text lets the author
        // send it again the moment they are unblocked.
        prompt.value = message
        messages.value.pop()
        return
      }

      const reason = errorMessageFor(turnError)

      pushMessage({ role: 'assistant', content: reason, failed: true, notice: true })
      prompt.value = message
    })
    .finally(() => {
      if (turn !== activeTurn || requestSessionId !== workingFormStore.historySessionId) return
      turnHasFiles.value = false
      workingFormStore.setAiChatBusy(false)
      focusPrompt()
    })
}

/**
 * Apply a turn's work and hand back one snapshot that undoes all of it.
 *
 * Both halves go through here so a turn is a single undo step regardless of
 * what it did. The snapshot is the rich kind — blocks, mode, size and settings —
 * because a mode switch reaches past the block list, and restoring blocks alone
 * would leave the old questions inside the new mode.
 *
 * Order matters: blocks first, then the mode, so the mode's prune runs over the
 * list this turn produced rather than the one it replaced.
 */
function applyTurn({ properties = null, style = null, title = null, settings = null, lifecycle = null, allowFieldOverage = false }) {
  const current = captureChatFormState(form.value)
  const settingsPatch = mergeChatSettings(form.value, settings)
  const next = {
    ...current,
    properties: Array.isArray(properties) ? properties : current.properties,
    title: title || current.title,
    presentation_style: style || current.presentation_style,
    form_settings: { ...current.form_settings, ...(settingsPatch || {}) },
  }
  // Whether the form is open lives outside the state a turn compares, so a
  // change to it is a change on its own.
  const lifecyclePatch = lifecycle && form.value
    ? Object.fromEntries(Object.entries(lifecycle).filter(([key, value]) => (form.value[key] ?? null) !== value))
    : {}
  const changesLifecycle = Object.keys(lifecyclePatch).length > 0
  if (!form.value || (sameCapturedChatState(next, current) && !changesLifecycle)) return null

  const snapshot = workingFormStore.captureFormSnapshot({ lifecycleKeys: Object.keys(lifecyclePatch) })

  if (Array.isArray(properties)) {
    if (workingFormStore.applyAiChatProperties(properties, currentWorkspace.value, { allowFieldOverage }) === false) return false
  }

  // Applied outright rather than proposed: renaming destroys nothing, and it
  // travels in this turn's undo step so one click puts the old name back.
  if (title && form.value) {
    form.value.title = title
  }

  // Same reasoning, and the same undo step. Nothing here destroys an answer or
  // a block — the worst case is a colour the owner did not want, which the undo
  // button on this very message puts back.
  if (settingsPatch) {
    applyChatSettings(form.value, settingsPatch)
  }

  // As the settings tabs set them; the form's own save stores them, through
  // the checks publishing and closing have there.
  for (const [key, value] of Object.entries(lifecyclePatch)) {
    form.value[key] = value
  }

  if (style && style !== current.presentation_style) {
    applyPresentationStyle({
      form: form.value,
      target: style,
      prune: true,
      seedImage: style === 'focused',
      autoNextEnabled,
    })
    workingFormStore.closeAllSidebars()
  }

  return snapshot
}

/** The mode a turn asked to switch to, or null when it asked for none. */
function styleFrom(proposals) {
  return (Array.isArray(proposals) ? proposals : [])
    .find(proposal => proposal?.action === 'set_presentation_style')?.style ?? null
}

/**
 * Carry out what the owner has just approved.
 *
 * The confirmation holds the work rather than a promise to recompute it, so
 * approving applies exactly what was described — not whatever a second model
 * call would produce now.
 */
function confirmProposal(message) {
  const confirmation = message?.confirmation
  if (!confirmation || confirmation.status !== 'pending' || isRunning.value) return

  if (confirmation.sessionId !== workingFormStore.historySessionId
    || !sameChatFormState(form.value, confirmation.expectedState)) {
    confirmation.status = 'expired'
    if (!message.snapshot) message.applicationStatus = 'stale'
    return
  }

  const snapshot = applyTurn({
    properties: confirmation.properties,
    style: confirmation.style,
    settings: confirmation.settings ?? null,
    allowFieldOverage: confirmation.allowFieldOverage === true,
  })
  if (snapshot === false) return

  // Kept only if the turn had not already applied something. A style-only
  // confirmation lets its harmless block edits land when the message arrives
  // and snapshots the form as it was *before* them; overwriting that with a
  // snapshot taken now would leave those edits with no way back.
  if (!message.snapshot) message.snapshot = snapshot
  message.applicationStatus = message.snapshot ? 'applied' : 'not_applied'
  message.afterState = message.snapshot ? captureChatFormState(form.value) : null
  // Only now do these describe the form, so only now are they shown as done.
  if (confirmation.changes.length) message.changes = confirmation.changes
  confirmation.status = 'applied'

  logEvent('ai_chat_confirmation_accepted', {
    reasons: confirmation.reasons.join(','),
    removed: confirmation.removes.length,
  })
  scrollToLatest()
}

/**
 * Decline only the action awaiting approval. Harmless edits already applied
 * remain undoable, and the transcript records which part was not carried out.
 */
function declineProposal(message) {
  const confirmation = message?.confirmation
  if (!confirmation || confirmation.status !== 'pending') return

  confirmation.status = 'declined'
  if (!message.snapshot) message.applicationStatus = 'not_applied'
  logEvent('ai_chat_confirmation_declined', { reasons: confirmation.reasons.join(',') })
}

/**
 * Save the signing round the owner has just approved.
 *
 * Read the round first: the proposal says which round it was prepared
 * against, and a round changed since — in the builder, in another tab — is
 * never written over. A form saved in between only moves the revision, so
 * the round itself is what is compared. Then the builder's own endpoint
 * saves it, with its validation, its plan checks and its revision check; the
 * editor's copy of the form takes the new revision the way the builder's
 * save gives it, so the next save of the form does not read as a conflict.
 */
function confirmSigningRound(message) {
  const round = message?.signingRound
  if (!round || round.status !== 'pending' || isRunning.value) return

  round.status = 'saving'
  round.error = null
  const formId = round.formId

  signingApi.steps.get(formId)
    .then((current) => {
      if (!hasFormDefinitionRevision(formId, current) || !sameSigningRound(current, round.basis)) {
        round.status = 'expired'
        return
      }

      const payload = signingRoundPayload(round, current.definition_revision)
      const submitted = form.value?.id === formId
        ? {
            ...snapshotFormDefinition(form.value, ['signing_flow_enabled', 'signing_flow_settings']),
            definition_revision: current.definition_revision,
            etag: current.etag,
          }
        : null

      return signingApi.steps.update(formId, payload).then((response) => {
        if (!hasFormDefinitionRevision(formId, response) || response.definition_revision < payload.expected_revision) {
          round.status = 'failed'
          round.error = t('editor.signing.save_unconfirmed')
          return
        }
        if (submitted && form.value?.id === formId) {
          reconcileRelatedDefinition(form.value, submitted, {
            ...response,
            signing_flow_settings: {
              ...submitted.signing_flow_settings,
              notify_respondent: response.notify_respondent,
              start_conditions: response.start_conditions,
            },
          })
        }
        round.status = 'applied'
        logEvent('ai_chat_signing_round_saved', { steps: round.steps.length, enabled: round.enabled })
      })
    })
    .catch((error) => {
      if (isFormRevisionFailure(error)) {
        round.status = 'expired'
        return
      }
      round.status = 'pending'
      if (handlePlanLimitError(error)) {
        round.error = t('editor.ai_chat.signing_round.plan_limit')
        return
      }
      const errors = error?.data?.errors || {}
      const first = Object.values(errors).flat().find(value => typeof value === 'string' && value)
      round.error = first || readableServerMessage(error, { locale: locale.value }) || t('editor.signing.save_failed')
    })
}

function declineSigningRound(message) {
  const round = message?.signingRound
  if (!round || round.status !== 'pending') return

  round.status = 'declined'
  logEvent('ai_chat_signing_round_declined', { steps: round.steps.length })
}

/**
 * Carry out a connection or a lifecycle change the owner has just approved.
 *
 * A connection is saved through the integrations endpoint the card uses, with
 * its validation and plan check — once: an address already connected by then,
 * in another tab or by a second click, is not connected twice. A lifecycle
 * change is set on the form the editor holds, the way the settings tabs set
 * it, inside an undo step of its own, and the form's save stores it.
 * Publishing a draft is the editor's publish button, pressed for the owner.
 */
function confirmRequest(message, request, nextOverride = null) {
  if (!request || request.status !== 'pending' || isRunning.value) return

  if (request.action === CONNECT_ACTION) {
    confirmConnection(request)
    return
  }
  if (request.action === NUMBERING_ACTION) {
    confirmNumbering(message, request, nextOverride)
    return
  }

  const publishDraft = request.changes.visibility === 'public' && form.value?.visibility === 'draft'
  const patch = lifecycleChanges(request, { withVisibility: !publishDraft })
  if (Object.keys(patch).length) {
    const snapshot = applyTurn({ lifecycle: patch })
    if (snapshot === false) {
      request.error = t('editor.ai_chat.requests.failed')
      return
    }

    if (snapshot) {
      if (!message.snapshot) {
        message.snapshot = snapshot
        message.applicationStatus = 'applied'
        message.afterState = captureChatFormState(form.value)
      } else {
        // The turn already applied edits and holds the form as it was before
        // them. Its undo puts these back too, each as it was before the turn
        // changed it.
        message.snapshot.lifecycle = { ...(snapshot.lifecycle || {}), ...(message.snapshot.lifecycle || {}) }
      }
      // What undo expects to find: a value changed again since, by hand, is
      // not the assistant's to take back.
      message.afterLifecycle = { ...(message.afterLifecycle || {}), ...patch }
    }
  }
  request.status = 'applied'
  logEvent('ai_chat_lifecycle_confirmed', { changes: Object.keys(request.changes).join(','), publish: publishDraft })
  if (publishDraft) emit('request-publish')
}

function confirmNumbering(message, request, nextOverride = null) {
  // Only a number the owner was shown as the request (or the next free one
  // they chose) moves the counter; otherwise it stays where it is.
  const next = Number.isInteger(nextOverride) ? nextOverride : (Number.isInteger(request.next) ? request.next : null)
  const fields = (request.fields || []).map(field => ({
    id: field.id,
    prefix: field.prefix,
    min_digits: field.min_digits,
  }))

  if (!form.value?.id) {
    for (const field of fields) {
      const target = (form.value?.properties || []).find(block => block?.id === field.id)
      if (!target) continue
      if (field.prefix) target.auto_increment_prefix = field.prefix
      else delete target.auto_increment_prefix
      if (Number.isInteger(field.min_digits)) target.auto_increment_min_digits = field.min_digits
      else delete target.auto_increment_min_digits
    }
    if (next !== null) workingFormStore.setPendingAutoNumberNext(next)
    request.status = 'applied'
    message.applicationStatus = 'applied'
    logEvent('ai_chat_numbering_applied_unsaved', { fields: fields.length, next: next || null })
    return
  }

  request.status = 'saving'
  request.error = null
  applyAutoNumbering(form.value, { next, fields }, workingFormStore)
    .then((numbering) => {
      request.status = 'applied'
      request.nextFree = null
      const valuesById = Object.fromEntries((numbering?.fields || []).map(field => [field.id, field.next_value]))
      request.fields = (request.fields || []).map(field => ({ ...field, next_value: valuesById[field.id] || field.next_value }))
      if (!message.snapshot) {
        message.applicationStatus = 'applied'
        message.afterState = captureChatFormState(form.value)
      }
      logEvent('ai_chat_numbering_saved', { fields: fields.length, next: next || null })
    })
    .catch((error) => {
      request.status = 'pending'
      if (handlePlanLimitError(error)) {
        request.error = t('editor.ai_chat.requests.auto_number.plan_limit')
        return
      }
      if (isFormRevisionFailure(error) || error?.response?.status === 412 || error?.status === 412) {
        request.status = 'expired'
        request.error = t('editor.ai_chat.confirm.expired_restored')
        return
      }
      const data = error?.response?.data || error?.data || {}
      if ((data.code === 'auto_number_taken' || error?.code === 'auto_number_taken') && Number.isInteger(data.next_free)) {
        request.error = t('editor.ai_chat.requests.auto_number.taken', { value: data.conflict?.value || '' })
        request.nextFree = data.next_free
        request.preview = { ...(request.preview || {}), next_free: data.next_free, next_free_values: data.next_free_values || [] }
        return
      }
      const errors = data.errors || {}
      const first = Object.values(errors).flat().find(value => typeof value === 'string' && value)
      request.error = first || readableServerMessage(error, { locale: locale.value }) || t('editor.ai_chat.requests.failed')
    })
}

function confirmConnection(request) {
  request.status = 'saving'
  request.error = null
  const formId = request.formId

  formsApi.integrations.list(formId)
    .then((integrations) => {
      if (alreadyConnected(integrations?.data ?? integrations, request.url)) {
        request.status = 'expired'
        request.error = t('editor.ai_chat.requests.already_connected')
        return
      }
      return formsApi.integrations.create(formId, request.payload).then(() => {
        request.status = 'applied'
        invalidateIntegrations(formId)
        logEvent('ai_chat_connection_saved', { integration: request.integrationId, service: request.service })
      })
    })
    .catch((error) => {
      request.status = 'pending'
      if (handlePlanLimitError(error)) {
        request.error = t('editor.ai_chat.requests.plan_limit')
        return
      }
      const errors = error?.data?.errors || {}
      const first = Object.values(errors).flat().find(value => typeof value === 'string' && value)
      request.error = first || readableServerMessage(error, { locale: locale.value }) || t('editor.ai_chat.requests.failed')
    })
}

function declineRequest(request) {
  if (!request || request.status !== 'pending') return
  request.status = 'declined'
  logEvent('ai_chat_request_declined', { action: request.action })
}

/**
 * Retire questions the conversation has moved past.
 *
 * A pending confirmation holds a block list computed against the form as it was
 * when that turn ran. Once a later turn edits the form, applying it would put
 * the older list back and silently undo the newer work. It is withdrawn rather
 * than recomputed, because what the owner was shown — and would be agreeing to —
 * no longer describes what would happen.
 */
function expirePendingConfirmations() {
  messages.value.forEach((entry) => {
    if (entry.confirmation?.status === 'pending') {
      entry.confirmation.status = 'expired'
      if (!entry.snapshot) entry.applicationStatus = 'not_applied'
    }
    // A round left unanswered is withdrawn the same way. The next turn reads
    // it as not saved, and asks again for whatever the owner still wants.
    if (entry.signingRound?.status === 'pending') {
      entry.signingRound.status = 'expired'
      if (!entry.snapshot) entry.applicationStatus = 'not_applied'
    }
    for (const request of entry.requests || []) {
      if (request.status === 'pending') {
        request.status = 'expired'
        if (!entry.snapshot) entry.applicationStatus = 'not_applied'
      }
    }
  })
}

function confirmationTitle(confirmation) {
  return confirmation.style
    ? t('editor.ai_chat.confirm.style_title', { style: styleLabel(confirmation.style) })
    : t('editor.ai_chat.confirm.delete_title')
}

function confirmationBody(confirmation) {
  const count = confirmation.removes.length

  // The sentence that decides this is "what do I lose", so it leads with the
  // answers when there are any to lose — a removed block on a form with 500
  // responses is a different event from one on a draft.
  if (confirmation.reasons.includes(CONFIRM_REASON_DATA_LOSS) || confirmation.hasSubmissions) {
    return t('editor.ai_chat.confirm.body_with_answers', { count })
  }

  return t('editor.ai_chat.confirm.body', { count })
}

function confirmationConfirmLabel(confirmation) {
  return confirmation.style
    ? t('editor.ai_chat.confirm.accept_style', { style: styleLabel(confirmation.style) })
    : t('editor.ai_chat.confirm.accept')
}

function resolvedConfirmationIcon(status) {
  if (status === 'applied') return 'i-heroicons-check-circle'
  if (status === 'expired') return 'i-heroicons-clock'
  return 'i-heroicons-x-circle'
}

/*
  A question that expired mid-conversation and one that expired because the
  page reloaded look identical in the data but are not the same fact. The
  in-session copy says the form has changed since — true when a later turn
  superseded the question, and simply false after a reload. A restored one gets
  its own line, which also has to say the thing the owner actually needs: that
  nothing was carried out, and asking again is how they get it.
*/
function confirmationStatusLabel(message) {
  const { status } = message.confirmation
  return status === 'expired' && message.restored
    ? t('editor.ai_chat.confirm.expired_restored')
    : t(`editor.ai_chat.confirm.${status}`)
}

function styleLabel(style) {
  return style === 'focused'
    ? t('editor.presentation.focused_label')
    : t('editor.presentation.classic_label')
}

function stop() {
  activeTurn += 1
  chat.cancel()
  workingFormStore.setAiChatBusy(false)
  // `cancelled` for the same reason as the other stop path: a deliberate halt
  // is not a turn that failed the author.
  pushMessage({ role: 'assistant', content: t('editor.ai_chat.stopped'), failed: true, cancelled: true })
  logEvent('ai_chat_turn_stopped')
}

/**
 * Restore the block list as it was before this turn.
 *
 * Later turns are rolled back with it — they were built on top of this one — so
 * they are marked as reverted rather than left offering a button that would put
 * back a form that no longer makes sense.
 */
function rollback(message) {
  if (!message.snapshot || message.rolledBack || isRunning.value) return

  const index = messages.value.indexOf(message)
  if (index < 0) return
  const affected = messages.value.slice(index).filter(entry => entry.snapshot && !entry.rolledBack)
  const latestApplied = affected.at(-1)
  // A later AI turn can already include a manual edit in its snapshot. Checking
  // only the latest result would let an older rollback erase that edit.
  const crossesOtherEdits = affected.some((entry, position) => position > 0
    && !sameChatFormState(entry.snapshot, affected[position - 1].afterState))
  // Whether the form is open sits outside the state compared above, so it is
  // checked on its own: each key as the confirmed turns left it, and put back
  // as it was before the earliest of them changed it.
  const lifecycleBefore = {}
  const lifecycleAfter = {}
  for (const entry of affected) {
    for (const [key, value] of Object.entries(entry.snapshot?.lifecycle || {})) {
      if (!Object.hasOwn(lifecycleBefore, key)) lifecycleBefore[key] = value
    }
    Object.assign(lifecycleAfter, entry.afterLifecycle || {})
  }
  const lifecycleMoved = Object.entries(lifecycleAfter).some(([key, value]) => (form.value?.[key] ?? null) !== value)
  if (!latestApplied?.afterState
    || !sameChatFormState(form.value, latestApplied.afterState)
    || crossesOtherEdits
    || lifecycleMoved) {
    message.rollbackBlocked = true
    return
  }
  message.rollbackBlocked = false
  workingFormStore.restoreFormSnapshot(Object.keys(lifecycleBefore).length
    ? { ...message.snapshot, lifecycle: lifecycleBefore }
    : message.snapshot)

  messages.value.forEach((entry, position) => {
    if (position < index) return
    if (entry.snapshot) entry.rolledBack = true
    // Undoing a turn answers its outstanding question too. Leaving the card
    // live would offer to apply a change on top of a form that no longer holds
    // the edits it was calculated against.
    if (entry.confirmation?.status === 'pending') {
      entry.confirmation.status = 'declined'
      if (!entry.snapshot) entry.applicationStatus = 'not_applied'
    }
  })

  logEvent('ai_chat_rolled_back')
  // Last, and deliberately: the transcript's own "undone" state is the primary
  // feedback, and the toast only adds that the *form* behind the modal moved.
  // Losing the analytics event to a toast failure would be the wrong trade.
  useAlert().success(t('editor.ai_chat.rollback_done'))
}

function close() {
  if (isRunning.value) return
  isOpen.value = false
}

/**
 * A different form has been loaded into the editor.
 *
 * The transcript and — far more importantly — the snapshots behind every
 * rollback button describe the form that was here before. Rolling one back
 * would overwrite this form's blocks with another form's, so the conversation
 * is retired with the form it was about.
 *
 * Keyed on the store's history session rather than on `form.id`, because a
 * newly created form has no id until its first save: an id-only check would
 * treat that save as a form change and throw away a conversation the author is
 * in the middle of.
 */
watch(() => workingFormStore.historySessionId, () => {
  if (isRunning.value) {
    stop()
  } else {
    activeTurn += 1
    workingFormStore.setAiChatBusy(false)
  }
  closeMentions()
  expandedChanges.value = new Set()
  // A read started against the form that was here is stopped with it. Left
  // running it would finish into this form's composer, write that form's
  // fields into a message about this one, and stamp the old form's completion
  // id onto the next turn.
  clearAttachment()
  // The conversation the previous form had is left in storage, not deleted:
  // switching away from a form is not the same as being finished with it, and
  // coming back should find the panel as it was left.
  restoreTranscript()
})

watch(() => props.open, (open) => {
  if (open) {
    previousFocus = import.meta.client ? document.activeElement : null
    // What is left is worth knowing before the first message, not after it.
    if (canUseAi.value) refreshQuota()
    // Selecting a field in the editor and then opening the assistant is the
    // most direct way to say "this one", so the tag is written for the author
    // rather than held invisibly. Only into an empty box: a draft someone came
    // back to finish is theirs, not ours to prepend to.
    const selected = form.value?.properties?.[workingFormStore.selectedFieldIndex]
    const seed = selected?.id ? formFields.value.find(block => block.id === selected.id) : null
    if (seed && !prompt.value.trim()) {
      prompt.value = `${MENTION_TRIGGER}${seed.name} `
    }
    focusPrompt()
    // Sized on open, not only on the next keystroke: a draft left behind from
    // last time, or an instruction a document read wrote into the box, is
    // already there and would otherwise be shown through a one-line window
    // until something was typed.
    isPinnedToLatest.value = true
    nextTick(autoGrow)
    scrollToLatest(true)
    return
  }

  // Closing mid-turn would leave the editor locked with nothing on screen
  // explaining why.
  if (isRunning.value) stop()
})

// The lock is the editor's, not the modal's: unmounting without releasing it
// would leave the form permanently uneditable.
onBeforeUnmount(() => {
  activeTurn += 1
  workingFormStore.setAiChatBusy(false)
})

/**
 * Bring back what was said about this form before the page was reloaded.
 *
 * Restored turns carry no snapshot, so they show their words and their receipts
 * but offer no rollback — see `ai-chat-transcript` for why replaying a stale
 * snapshot over a form that has moved on is not an undo.
 */
function restoreTranscript() {
  const restored = loadTranscript(formId.value)
  messages.value = restored.map((message) => {
    messageSeq += 1
    // The fresh id goes last on purpose. Ids key both Vue's list rendering and
    // the follow-up chips, so a restored message must not be able to decide a
    // later message's identity. Today `loadTranscript` rebuilds each entry
    // through an allow-list that drops `id`, so nothing is being overridden —
    // and this ordering is what keeps that an implementation detail of storage
    // rather than something this component silently depends on.
    return { ...message, id: messageSeq }
  })
  seedOriginMessage()
}

/**
 * Put the request this form was built from at the top of its conversation.
 *
 * Every later message is an edit to something, and until now the assistant
 * joined the conversation with no idea what that something was for: an author
 * who wrote "a registration form for our summer camp, ages 6-12" on the create
 * screen and then asked "add a field for allergies" was talking to a model
 * that had never heard of the camp. The founding request is the brief, so it
 * is the first thing in the transcript and the first thing in the history that
 * travels with every turn.
 *
 * Read from the server rather than kept in local storage: it is a fact about
 * the form, not about this browser, so it survives a different machine and
 * cannot drift from what was actually sent.
 */
function seedOriginMessage() {
  const requestFormId = formId.value
  if (!requestFormId) return
  if (messages.value.some(message => message.origin)) return

  const cached = originCache.get(requestFormId)
  if (cached === 'loading') return
  if (cached !== undefined) {
    placeOriginMessage(cached, requestFormId)
    return
  }

  originCache.set(requestFormId, 'loading')
  formsApi.ai.origin(requestFormId)
    .then((response) => {
      const origin = response?.ai_origin
      const names = (origin?.attachments || []).map(file => file.name).filter(Boolean)
      const prompt = String(origin?.prompt || '')
      const seedable = prompt || names.length ? { prompt, attachments: names } : null

      originCache.set(requestFormId, seedable)
      placeOriginMessage(seedable, requestFormId)
    })
    .catch(() => {
      // A form built by hand has no founding request, and a failed lookup is
      // indistinguishable from that to the author. Allowing a retry on the
      // next open is the whole recovery.
      originCache.delete(requestFormId)
    })
}

/**
 * Put a resolved founding request at the top, if it still belongs there.
 *
 * Separate from the read because a restored transcript re-seeds from cache:
 * the form may have been switched, or a turn may have landed, since it was
 * looked up.
 */
function placeOriginMessage(origin, requestFormId) {
  if (!origin) return
  if (formId.value !== requestFormId) return
  if (messages.value.some(message => message.origin)) return

  messageSeq += 1
  messages.value.unshift({
    id: messageSeq,
    role: 'user',
    content: origin.prompt,
    attachments: origin.attachments,
    origin: true,
    // No rollback, no receipts: this turn happened before the editor
    // existed, and there is nothing here to undo.
    restored: true,
    changes: [],
    snapshot: null,
  })
}

/**
 * Persisted on every change rather than on close, because the way an editor
 * session most often ends is a reload or a closed tab, neither of which runs a
 * close handler. `deep` because a turn is edited in place after it lands — a
 * confirmation resolving and a rollback both mutate an existing message.
 */
watch([messages, formId], () => saveTranscript(formId.value, messages.value), { deep: true })

onMounted(restoreTranscript)
</script>

<style scoped>
.ai-chat-spark {
  background: linear-gradient(135deg, var(--color-brand-600), var(--color-accent-500));
}

/*
  These rows are 20px of text. That is fine to click and awkward to tap, and
  the chevron that says "this one opens" is revealed by hover, which a finger
  never produces — so on a phone the change list reads as static text that
  happens to be interactive. Give touch a real target and a visible
  affordance; leave the quiet hover treatment to pointers.
*/
@media (hover: none), (pointer: coarse) {
  .ai-chat-tap {
    min-height: 2rem;
    padding-top: 0.3125rem;
    padding-bottom: 0.3125rem;
  }

  .ai-chat-affordance {
    opacity: 0.45;
  }
}

/*
  The composer.

  One object with one border, so the textarea inside it has none of its own —
  the shell takes the focus ring for everything it holds. What used to be a
  bordered box with three bordered buttons standing beside it is now a single
  surface with quiet tools along its bottom edge and one filled control for the
  one action every message ends with.
*/
.ai-chat-field {
  position: relative;
  overflow-y: auto;
}

.ai-chat-textarea {
  position: relative;
  z-index: 1;
  display: block;
  width: 100%;
  resize: none;
  border: 0;
  background: transparent;
  /* Never scrolls itself — `.ai-chat-field` is the scroller. */
  overflow: hidden;
  padding: 0.75rem 0.875rem 0.25rem;
  /*
    Every metric below is repeated verbatim on `.ai-chat-mirror`. They are the
    contract between the two: the mirror paints boxes where it believes the
    glyphs are, and any property that changes where a glyph lands — the family
    as much as the size — has to be the same on both or the pills drift out from
    under the words. `font-family` is spelled out rather than left to Tailwind's
    preflight, which is the only reason a textarea inherits it at all.
  */
  font-family: inherit;
  font-size: 0.875rem;
  font-weight: 400;
  letter-spacing: normal;
  line-height: 1.5rem;
  white-space: pre-wrap;
  overflow-wrap: break-word;
  color: var(--color-ink-900);
}

.ai-chat-textarea:focus {
  outline: none;
}

.ai-chat-textarea::placeholder {
  color: var(--color-ink-500);
}

.ai-chat-textarea:disabled {
  color: var(--color-ink-400);
}

/*
  The pills, painted behind the words.

  Every property here that also appears above must match it exactly — padding,
  font, line height, wrapping — or the backgrounds drift out from under the text
  they belong to. `color: transparent` because the glyphs are the textarea's
  job: keeping them there is what preserves the caret, the selection, the
  spellchecker, IME composition and RTL behaviour, all of which a rich editor
  would have had to reimplement.
*/
.ai-chat-mirror {
  position: absolute;
  /*
    Top and sides only. Left to size itself vertically it matches the textarea's
    full content height and scrolls with it inside `.ai-chat-field`, where
    `inset: 0` would have pinned it to the visible box and left it behind the
    moment the box scrolled.
  */
  top: 0;
  inset-inline: 0;
  z-index: 0;
  padding: 0.75rem 0.875rem 0.25rem;
  font-family: inherit;
  font-size: 0.875rem;
  font-weight: 400;
  letter-spacing: normal;
  line-height: 1.5rem;
  color: transparent;
  white-space: pre-wrap;
  overflow-wrap: break-word;
  pointer-events: none;
  user-select: none;
}

.ai-chat-mirror-tag {
  border-radius: 0.375rem;
  background: var(--color-brand-50);
  box-shadow: inset 0 0 0 1px var(--color-brand-200);
  /*
    Padding would move the text above out of alignment, so the pill is grown
    with a matching negative margin instead: it reads as breathing room and
    occupies no width at all. Measured — the pill lands exactly 3px outside the
    glyphs on each side and nothing after it shifts.
  */
  padding-inline: 0.1875rem;
  margin-inline: -0.1875rem;
}

.ai-chat-tool {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 2rem;
  width: 2rem;
  border-radius: 0.5rem;
  color: var(--color-ink-500);
  transition: background-color 120ms ease, color 120ms ease;
}

.ai-chat-tool:hover:not(:disabled) {
  background: var(--color-ink-100);
  color: var(--color-ink-800);
}

.ai-chat-tool:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 1px;
}

.ai-chat-tool:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.ai-chat-send {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 2rem;
  width: 2rem;
  border-radius: 9999px;
  background: var(--color-brand-600);
  color: #fff;
  transition: background-color 120ms ease, opacity 120ms ease, transform 120ms ease;
}

.ai-chat-send:hover:not(:disabled) {
  background: var(--color-brand-700);
}

.ai-chat-send:active:not(:disabled) {
  transform: scale(0.94);
}

.ai-chat-send:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

/*
  Dimmed rather than hidden: the send button is the anchor of the whole row,
  and a control that vanishes when the box is empty makes the composer look
  different every time it is used. Light fill with a muted glyph rather than a
  solid grey disc — an inactive control should read as inactive, not as a
  second, colourless button competing with the one beside it.
*/
.ai-chat-send:disabled {
  background: var(--color-ink-100);
  color: var(--color-ink-400);
  cursor: not-allowed;
}

/* The paper plane points the way the language reads.
 *
 * Written as a plain descendant selector, NOT `:global([dir='rtl']) .icon`.
 * Vue's scoped-style compiler treats `:global()` as "this selector is global"
 * and replaces the *whole* selector with whatever is inside the parentheses —
 * the `.ai-chat-send-icon` part is discarded. That published
 * `[dir='rtl'] { transform: scaleX(-1) }` globally, mirroring `<html dir=rtl>`
 * and every element carrying `dir="rtl"`, which rendered Hebrew back-to-front
 * across the product. A scoped rule only appends the scope attribute to the
 * last compound selector, so `[dir='rtl'] .ai-chat-send-icon` compiles to
 * `[dir='rtl'] .ai-chat-send-icon[data-v-x]` — exactly the intent. */
[dir='rtl'] .ai-chat-send-icon {
  transform: scaleX(-1);
}

/*
  Tools are 32px, which is right for a pointer and short of the 44px a finger
  wants. Grown on touch without moving anything: the row is centred, so the
  extra height is taken symmetrically and the composer's own padding absorbs it.
*/
@media (hover: none), (pointer: coarse) {
  .ai-chat-tool,
  .ai-chat-send {
    height: 2.5rem;
    width: 2.5rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ai-chat-send,
  .ai-chat-tool {
    transition: none;
  }

  .ai-chat-send:active:not(:disabled) {
    transform: none;
  }
}
</style>
