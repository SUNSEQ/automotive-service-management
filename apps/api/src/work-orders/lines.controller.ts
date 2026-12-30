import { Body, Controller, Delete, Param, Patch, Post, Query } from '@nestjs/common';
import {
  JobCreateInput,
  JobUpdateInput,
  LaborLineCreateInput,
  LaborLineUpdateInput,
  PartLineCreateInput,
  PartLineUpdateInput,
  VersionQuery,
} from '@asm/shared';
import type { SessionUser, WorkOrderDetail } from '@asm/shared';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { ParseUuidPipe } from '../common/uuid-param.pipe';
import { ZodPipe } from '../common/zod-pipe';
import { LinesService } from './lines.service';

const idPipe = new ParseUuidPipe();
const versionPipe = new ZodPipe(VersionQuery);

@Roles('ADMIN', 'MANAGER', 'ADVISOR')
@Controller('work-orders/:id/jobs')
export class LinesController {
  constructor(private readonly lines: LinesService) {}

  @Post()
  createJob(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Body(new ZodPipe(JobCreateInput)) body: JobCreateInput,
  ): Promise<WorkOrderDetail> {
    return this.lines.createJob(user, id, body);
  }

  @Patch(':jobId')
  updateJob(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Param('jobId', idPipe) jobId: string,
    @Body(new ZodPipe(JobUpdateInput)) body: JobUpdateInput,
  ): Promise<WorkOrderDetail> {
    return this.lines.updateJob(user, id, jobId, body);
  }

  @Delete(':jobId')
  deleteJob(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Param('jobId', idPipe) jobId: string,
    @Query(versionPipe) q: VersionQuery,
  ): Promise<WorkOrderDetail> {
    return this.lines.deleteJob(user, id, jobId, q.version);
  }

  @Post(':jobId/labor-lines')
  createLabor(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Param('jobId', idPipe) jobId: string,
    @Body(new ZodPipe(LaborLineCreateInput)) body: LaborLineCreateInput,
  ): Promise<WorkOrderDetail> {
    return this.lines.createLaborLine(user, id, jobId, body);
  }

  @Patch(':jobId/labor-lines/:lineId')
  updateLabor(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Param('jobId', idPipe) jobId: string,
    @Param('lineId', idPipe) lineId: string,
    @Body(new ZodPipe(LaborLineUpdateInput)) body: LaborLineUpdateInput,
  ): Promise<WorkOrderDetail> {
    return this.lines.updateLaborLine(user, id, jobId, lineId, body);
  }

  @Delete(':jobId/labor-lines/:lineId')
  deleteLabor(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Param('jobId', idPipe) jobId: string,
    @Param('lineId', idPipe) lineId: string,
    @Query(versionPipe) q: VersionQuery,
  ): Promise<WorkOrderDetail> {
    return this.lines.deleteLaborLine(user, id, jobId, lineId, q.version);
  }

  @Post(':jobId/part-lines')
  createPart(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Param('jobId', idPipe) jobId: string,
    @Body(new ZodPipe(PartLineCreateInput)) body: PartLineCreateInput,
  ): Promise<WorkOrderDetail> {
    return this.lines.createPartLine(user, id, jobId, body);
  }

  @Patch(':jobId/part-lines/:lineId')
  updatePart(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Param('jobId', idPipe) jobId: string,
    @Param('lineId', idPipe) lineId: string,
    @Body(new ZodPipe(PartLineUpdateInput)) body: PartLineUpdateInput,
  ): Promise<WorkOrderDetail> {
    return this.lines.updatePartLine(user, id, jobId, lineId, body);
  }

  @Delete(':jobId/part-lines/:lineId')
  deletePart(
    @CurrentUser() user: SessionUser,
    @Param('id', idPipe) id: string,
    @Param('jobId', idPipe) jobId: string,
    @Param('lineId', idPipe) lineId: string,
    @Query(versionPipe) q: VersionQuery,
  ): Promise<WorkOrderDetail> {
    return this.lines.deletePartLine(user, id, jobId, lineId, q.version);
  }
}
