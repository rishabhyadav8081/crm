// What a client sees for a request. Internal task wording, comments and assignees are never shown.
const taskStages = { Assigned: 'Approved', 'In progress': 'In progress', Blocked: 'On hold', 'In review': 'In progress', Complete: 'Complete' }
export function requestStage(request, task) {
  if (request.status === 'Pending') return 'Waiting for approval'
  if (request.status === 'Declined') return 'Declined'
  return task ? taskStages[task.status] || 'Approved' : 'Closed'
}
export const openStages = ['Waiting for approval', 'Approved', 'In progress', 'On hold']
