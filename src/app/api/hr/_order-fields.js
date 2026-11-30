// 需求單欄位的共用驗證（管理者新增／修改共用）。回傳 { error } 或 { values }。
import { cleanCareRecipient, jobOrderExtrasError, needsCareRecipient, parseIssueDate, parseMonthlySalary, parseWorkPeriod } from '@/lib/hr-employer-profile';
import { clean, validDate } from './_shared';

export function parseOrderFields(body) {
  const jobType = clean(body.jobType, 120), headcount = Number(body.headcount);
  if (!jobType || !Number.isInteger(headcount) || headcount < 1 || headcount > 100 || !validDate(body.expectedStartDate)) {
    return { error: '工作類型、需求人數或日期格式不正確。' };
  }
  const salary = parseMonthlySalary(body.monthlySalary);
  const work = parseWorkPeriod(body.workMonths, body.workDays);
  const issue = parseIssueDate(body.issueDate);
  const care = needsCareRecipient(jobType) ? cleanCareRecipient(body.careRecipient) : {};
  const extrasError = jobOrderExtrasError({ jobType, monthlySalary: body.monthlySalary, workMonths: body.workMonths, workDays: body.workDays, issueDate: body.issueDate, careRecipient: care });
  if (extrasError) return { error: extrasError };
  return { values: { jobType, headcount, description: clean(body.description, 3000), expectedStartDate: body.expectedStartDate || null, salary: salary.value, work, issue: issue.value, care } };
}
