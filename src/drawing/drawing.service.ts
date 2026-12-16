import { Injectable, NotFoundException, BadRequestException, InternalServerErrorException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  DrawingFileType,
  Discipline,
  DrawingStatus,
} from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';
import {
  extractIFCDimensions
} from './ifc-extractor';
import { DimensionSheetData,
  generateDimensionSheets,
} from './quantity-rules';
import { IFCExtractedData } from './types';

@Injectable()
export class DrawingService {
  constructor(private prisma: PrismaService) {}

  private async checkProjectAccess(projectId: string, userId: string, requireWrite = false): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (user.role === 'ADMIN') {
      return;
    }

    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
    });
    if (!project) {
      throw new NotFoundException('Project not found');
    }

    if (project.createdById === userId) {
      return;
    }

    const membership = await this.prisma.teamMember.findFirst({
      where: {
        userId,
        team: { ownerId: project.createdById }
      }
    });

    if (!membership) {
      throw new NotFoundException('Project not found or access denied');
    }

    if (requireWrite && membership.role === 'VIEWER') {
      throw new ForbiddenException('Access denied: Viewer role has read-only access');
    }
  }

  async createWithFile(
    file: Express.Multer.File,
    data: {
      projectId: string;
      drawingNo: string;
      title: string;
      discipline: Discipline; 
      revision: string;
      issueDate: string | Date;
      scale: string;
      status: DrawingStatus; 
      fileType: DrawingFileType;
    },
    userId: string,
  ) {
    try {
      await this.checkProjectAccess(data.projectId, userId, true);

      const uploadDir = path.join(__dirname, '..', '..', 'uploads');
      if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);

      const filePath = path.join(uploadDir, `${Date.now()}-${file.originalname}`);
      fs.writeFileSync(filePath, file.buffer);

      // Auto-detect fileType from extension if frontend sends unknown type
      const ext = path.extname(file.originalname).toLowerCase();
      let resolvedFileType: DrawingFileType = data.fileType;
      if (ext === '.ifc') resolvedFileType = DrawingFileType.IFC;
      else if (ext === '.pln') resolvedFileType = DrawingFileType.PLN;
      else if (['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp'].includes(ext)) resolvedFileType = DrawingFileType.IMAGE;

      let dimensions: IFCExtractedData | null = null;
      // Only .ifc files can be parsed by web-ifc (not .pln native ArchiCAD format)
      if (resolvedFileType === DrawingFileType.IFC) {
        try {
          dimensions = await extractIFCDimensions(filePath);
        } catch (err) {
          // Non-fatal — log and continue; dimension sheets won't be auto-generated
          console.warn('[drawing] IFC extraction failed, saving file without dimensions:', err.message);
        }
      }

      const drawing = await this.prisma.drawingRegister.create({
        data: {
          projectId: data.projectId,
          drawingNo: data.drawingNo,
          title: data.title,
          discipline: data.discipline,
          revision: data.revision,
          issueDate: new Date(data.issueDate),
          scale: data.scale,
          status: data.status,
          fileUrl: filePath,
          fileType: resolvedFileType,
          ...( dimensions ? {
            length: dimensions.length,
            width: dimensions.width,
            height: dimensions.height,
          } : {}),
        },
      });

      if (resolvedFileType === DrawingFileType.IFC && dimensions) {
        const rateItems = await this.prisma.rateItem.findMany();
        const rateMap = new Map(rateItems.map(r => [r.code, r.rate]));
        const sheets: DimensionSheetData[] = generateDimensionSheets(dimensions, rateMap);
        if (sheets.length > 0) {
          try {
            await this.prisma.dimensionSheet.createMany({
              data: sheets.map(sheet => ({
                drawingId: drawing.id,   
                code: sheet.code,
                description: sheet.description,
                unit: sheet.unit,
                rate: sheet.rate,
                quantity: sheet.quantity,
                total: sheet.total,
                length: sheet.length ?? null,
                width: sheet.width ?? null,
                height: sheet.height ?? null,
              })),
            });
          } catch (err) {
            throw new InternalServerErrorException('Failed to create dimension sheets: ' + err.message);
          }
        }
      }

      return drawing;
    } catch (err) {
      if (err instanceof NotFoundException || err instanceof BadRequestException || err instanceof InternalServerErrorException || err instanceof ForbiddenException) {
        throw err;
      }
      throw new InternalServerErrorException('Failed to create drawing: ' + err.message);
    }
  }

  async findByProject(projectId: string, userId: string) {
    try {
      await this.checkProjectAccess(projectId, userId, false);
      return await this.prisma.drawingRegister.findMany({
        where: { projectId },
        include: { dimensionSheets: true },
        orderBy: { issueDate: 'desc' },
      });
    } catch (err) {
      if (err instanceof NotFoundException || err instanceof ForbiddenException) throw err;
      throw new InternalServerErrorException('Failed to fetch drawings: ' + err.message);
    }
  }

  async findOne(id: string, userId: string) {
    try {
      const drawing = await this.prisma.drawingRegister.findUnique({
        where: { id },
        include: { dimensionSheets: true },
      });
      if (!drawing) throw new NotFoundException('Drawing not found');
      
      await this.checkProjectAccess(drawing.projectId, userId, false);
      return drawing;
    } catch (err) {
      if (err instanceof NotFoundException || err instanceof ForbiddenException) throw err;
      throw new InternalServerErrorException('Failed to fetch drawing: ' + err.message);
    }
  }

  async update(
    id: string,
    data: Partial<{
      drawingNo: string;
      title: string;
      discipline: Discipline; 
      revision: string;
      issueDate: string | Date;
      scale: string;
      status: DrawingStatus; 
    }>,
    userId: string,
  ) {
    try {
      const drawing = await this.findOne(id, userId);
      await this.checkProjectAccess(drawing.projectId, userId, true);

      return await this.prisma.drawingRegister.update({
        where: { id },
        data: {
          ...data,
          ...(data.issueDate && { issueDate: new Date(data.issueDate) }),
        },
      });
    } catch (err) {
      if (err instanceof NotFoundException || err instanceof ForbiddenException) throw err;
      throw new InternalServerErrorException('Failed to update drawing: ' + err.message);
    }
  }

  async remove(id: string, userId: string) {
    try {
      const drawing = await this.findOne(id, userId);
      await this.checkProjectAccess(drawing.projectId, userId, true);

      return await this.prisma.drawingRegister.delete({ where: { id } });
    } catch (err) {
      if (err instanceof NotFoundException || err instanceof ForbiddenException) throw err;
      throw new InternalServerErrorException('Failed to delete drawing: ' + err.message);
    }
  }
}
