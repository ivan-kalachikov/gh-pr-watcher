<script setup lang="ts">
import { computed } from "vue";
import AppIcon from "../AppIcon.vue";
import StatusIcon from "./StatusIcon.vue";
import { reviewSide, type ReviewPr } from "../../lib/review-view.js";

const props = defineProps<{ pr: ReviewPr }>();

const side = computed(() => reviewSide(props.pr));
</script>

<template>
  <span class="rv__side">
    <span class="size" :title="side.size.title">{{ side.size.text }}</span>
    <StatusIcon v-if="side.review" v-bind="side.review" />
    <span v-if="side.threads" class="rv__threads" :title="side.threads.title"><AppIcon name="comment" />{{ side.threads.count }}</span>
    <StatusIcon v-if="side.ci" v-bind="side.ci" />
  </span>
</template>
