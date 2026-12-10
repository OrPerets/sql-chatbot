import { chatActor, ownsChat } from "@/lib/chat-access";
import { NextResponse } from 'next/server'
import { getChatMessages, saveChatMessage, updateChatSessionOpenAIState } from '@/lib/chat'
import type { ResponseCitation, ResponseTurnMetadata } from '@/lib/openai/contracts'
import { ObjectId } from 'mongodb'

function isValidSessionId(sessionId: string) {
  return ObjectId.isValid(sessionId)
}

export async function GET(
  request: Request,
  context: { params: Promise<{ sessionId: string }> }
) {
  try {
    const params = await context.params
    const { sessionId } = params
    const actor = await chatActor(request)
    if (!actor || !await ownsChat(sessionId, actor)) return NextResponse.json({ error: "Chat unavailable" }, { status: 404 })
    if (!isValidSessionId(sessionId)) {
      return NextResponse.json({ error: 'Invalid sessionId' }, { status: 400 })
    }

    const messages = await getChatMessages(sessionId)
    return NextResponse.json(messages)
  } catch (error) {
    console.error('Error fetching chat messages:', error)
    return NextResponse.json({ error: 'Failed to fetch chat messages' }, { status: 500 })
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ sessionId: string }> }
) {
  try {
    const params = await context.params
    const { sessionId } = params
    const actor = await chatActor(request)
    if (!actor || !await ownsChat(sessionId, actor)) return NextResponse.json({ error: "Chat unavailable" }, { status: 404 })
    if (!isValidSessionId(sessionId)) {
      return NextResponse.json({ error: 'Invalid sessionId' }, { status: 400 })
    }

    const body = await request.json()
    const role = body.role
    const text = body.message || body.text
    const userId = actor.id
    const citations = Array.isArray(body.citations)
      ? (body.citations as ResponseCitation[])
      : []
    const metadata =
      body.metadata && typeof body.metadata === 'object'
        ? (body.metadata as ResponseTurnMetadata)
        : null
    const structuredContent =
      body.structuredContent && typeof body.structuredContent === 'object'
        ? body.structuredContent
        : null
    
    if (!role || !text) {
      return NextResponse.json({ error: 'role and message are required' }, { status: 400 })
    }
    
    const message = await saveChatMessage(sessionId, role, text, {
      citations,
      metadata,
      structuredContent,
    })

    if (role === 'assistant' && metadata?.sessionId) {
      await updateChatSessionOpenAIState(sessionId, {
        sessionId: metadata.sessionId,
        lastResponseId: metadata.responseId || null,
        canonicalStateStrategy: 'previous_response_id',
        store: metadata.store,
        truncation: metadata.truncation || null,
        promptCacheKey: metadata.promptCacheKey || null,
        safetyIdentifier: metadata.safetyIdentifier || null,
        updatedAt: new Date(),
      })
    }
    
    // Track student activity for AI analysis (Sprint 3)
    if (userId && role === 'user') {
      try {
        const { trackStudentQuestion, trackStudentHelpRequest } = await import('@/lib/data-collection-hooks')
        
        // Analyze message for topic and help request indicators
        const topic = extractTopicFromMessage(text)
        const isHelpRequest = detectHelpRequest(text)
        
        if (isHelpRequest) {
          await trackStudentHelpRequest(userId, 'chat_help_request')
        } else {
          await trackStudentQuestion(userId, text, topic)
        }
      } catch (trackingError) {
        console.error('Error tracking student activity:', trackingError)
        // Don't fail the main request if tracking fails
      }
    }
    
    return NextResponse.json(message)
  } catch (error) {
    console.error('Error saving chat message:', error)
    return NextResponse.json({ error: 'Failed to save chat message' }, { status: 500 })
  }
}

// Helper functions for message analysis
function extractTopicFromMessage(message: string): string {
  const lowerMessage = message.toLowerCase()
  
  if (lowerMessage.includes('join') || lowerMessage.includes('מחבר')) {
    return 'joins'
  } else if (lowerMessage.includes('group by') || lowerMessage.includes('aggregat') || lowerMessage.includes('סכום')) {
    return 'aggregations'
  } else if (lowerMessage.includes('subquery') || lowerMessage.includes('תת-שאילתה')) {
    return 'subqueries'
  } else if (lowerMessage.includes('select') || lowerMessage.includes('בחר')) {
    return 'basic_select'
  } else if (lowerMessage.includes('create') || lowerMessage.includes('יצור')) {
    return 'ddl'
  } else if (lowerMessage.includes('insert') || lowerMessage.includes('הכנס')) {
    return 'dml'
  } else {
    return 'general_sql'
  }
}

function detectHelpRequest(message: string): boolean {
  const helpKeywords = ['help', 'עזרה', 'explain', 'הסבר', 'how to', 'איך', 'tutorial', 'מדריך']
  const lowerMessage = message.toLowerCase()
  return helpKeywords.some(keyword => lowerMessage.includes(keyword))
}
