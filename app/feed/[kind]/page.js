'use client';
import { useParams } from 'next/navigation';
import Feed from '../../../components/Feed';

const INTRO = {
  learn: 'Questions, study resources and exam updates from the community.',
  env: 'Report a local environmental problem, suggest practical solutions, and mark it solved when it’s fixed.',
  talk: 'Useful, respectful discussions. No political campaigning.',
};
export default function FeedPage() {
  const { kind } = useParams();
  return <Feed kind={kind} intro={INTRO[kind]} />;
}
